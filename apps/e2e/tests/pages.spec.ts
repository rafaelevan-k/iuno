import { createAccount, createApiClient, recordPrice } from "../src/account.js";
import { expect, test } from "../src/test.js";

const PAGES = [
  "/dashboard", "/portfolio", "/portfolio?tab=performance", "/portfolio?tab=transactions", "/portfolio?tab=income", "/portfolio/import", "/portfolio/scenarios",
  "/goals", "/explore", "/explore/import", "/explore/compare", "/recommendations", "/recommendations/new", "/assistant", "/behavior", "/behavior?tab=journal", "/behavior?tab=reviews",
  "/notifications", "/learn", "/sync", "/system-health", "/settings", "/settings/finances", "/settings/risk-profile", "/settings/limits", "/settings/ai", "/settings/notifications",
  "/settings/data-sources", "/settings/security", "/settings/privacy", "/settings/privacy/delete-account",
];

/** What breaks on them fails the test through its `context`. */
test("every page opens from its address, and nothing breaks on it", async ({ page, context }) => {
  test.slow();
  const api = createApiClient(context.request);
  const { fund } = await createAccount(api);
  await recordPrice(api, fund, "1560");
  for (const address of [...PAGES, `/explore/${fund.id}`]) {
    await test.step(address, async () => {
      await page.goto(address);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
      await expect(page).toHaveURL(address);
    });
  }
});
