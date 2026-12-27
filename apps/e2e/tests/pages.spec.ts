import type { Page } from "@playwright/test";

import { createAccount, createApiClient, recordPrice } from "../src/account.js";
import { jakartaDay } from "../src/dates.js";
import { askForRecommendation } from "../src/recommendation.js";
import { expect, test } from "../src/test.js";

const PAGES = [
  "/dashboard", "/portfolio", "/portfolio?tab=performance", "/portfolio?tab=transactions", "/portfolio?tab=income", "/portfolio/import", "/portfolio/scenarios",
  "/goals", "/explore", "/explore?tab=watchlist", "/explore/import", "/explore/compare", "/recommendations", "/recommendations/new", "/assistant", "/behavior", "/behavior?tab=journal", "/behavior?tab=reviews",
  "/learn", "/sync", "/system-health", "/settings", "/settings/finances", "/settings/risk-profile", "/settings/limits", "/settings/ai", "/settings/notifications",
  "/settings/data-sources", "/settings/security", "/settings/privacy", "/settings/privacy/delete-account",
];

/** Opens an address like a link from outside would, and waits until it has loaded what it needs. */
async function open(page: Page, address: string) {
  const response = await page.goto(address);
  // A page that is not there has a heading as well.
  expect(response?.status()).toBe(200);
  // Some addresses open a dialog, and what is behind it is hidden from a screen reader.
  await expect(page.getByRole("heading", { level: 1, includeHidden: true })).toBeVisible();
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
  // Nor is a page there when all it can say is that it could not load.
  await expect(page.getByRole("button", { name: "Coba lagi" })).toHaveCount(0);
}

/** What breaks on them fails the test through its `context`. */
test("every page opens from its address, and nothing breaks on it", async ({ page, context }) => {
  test.slow();
  const api = createApiClient(context.request);
  const { fund } = await createAccount(api);
  await recordPrice(api, fund, "1560");
  for (const address of [...PAGES, `/explore/${fund.id}`]) {
    await test.step(address, async () => {
      await open(page, address);
      await expect(page).toHaveURL(address);
    });
  }
});

test("no link leads to a page or a part of one that is not there", async ({ page, context }) => {
  test.slow();
  const api = createApiClient(context.request);
  const { fund, goal } = await createAccount(api);
  await recordPrice(api, fund, "1560");
  await api("POST", "/v1/portfolio/transactions", { type: "subscription", instrumentId: fund.id, quantity: "500", unitPrice: "1500", grossAmount: "750000", occurredAt: `${jakartaDay(-5)}T02:00:00.000Z`, goalId: goal.id });
  await api("POST", "/v1/journal", { thesis: "Dana ini stabil.", instrumentId: fund.id, reviewOn: jakartaDay(1) });
  await page.goto("/recommendations/new");
  await askForRecommendation(page);
  await expect(page).toHaveURL(/\/recommendations\/[0-9a-f-]{36}$/);

  // Where each link leads, with where it stands.
  const waiting = new Map([...PAGES, new URL(page.url()).pathname].map((address) => [address, "the list of pages"]));
  const parts = new Map<string, Set<string>>();
  for (const [address, from] of waiting) {
    await test.step(`${address}, from ${from}`, async () => {
      await open(page, address);
      const ids = new Set(await page.locator("[id]").evaluateAll((elements) => elements.map(({ id }) => id)));
      parts.set(address, ids);
      for (const href of await page.locator("a").evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""))) {
        expect(href, "a link without an address").not.toBe("");
        const url = new URL(href, page.url());
        if (url.origin !== new URL(page.url()).origin || url.pathname.startsWith("/api/")) continue;
        const target = url.pathname + url.search;
        if (!waiting.has(target)) waiting.set(target, address);
        // The parts of a page that was not opened yet are looked at from its own table of contents.
        if (url.hash !== "" && parts.has(target)) expect(parts.get(target), href).toContain(decodeURIComponent(url.hash.slice(1)));
      }
    });
  }
  expect(waiting.size).toBeGreaterThan(PAGES.length + 5);
});
