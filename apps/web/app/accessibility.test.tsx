import "fake-indexeddb/auto";
import type { SyncConflict } from "@iuno/contracts";
import { waitFor } from "@testing-library/react";
import { http, HttpResponse, type HttpHandler } from "msw";
import type { Metadata } from "next";
import { readdirSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { AppShell } from "@/components/app-shell/app-shell";
import { fieldsOfTransaction } from "@/lib/offline/fields";
import { makeThread } from "@/test/assistant-handlers";
import { authHandlers } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { behaviorHandlers, makeSignal } from "@/test/behavior-handlers";
import { comparisonHandler } from "@/test/comparison-handlers";
import { conflictHandlers } from "@/test/conflict-handlers";
import { shiftDate } from "@/test/dates";
import { installFakeEventSource } from "@/test/event-source";
import { deposit, moneyMarketFund, subscription, summary } from "@/test/fixtures";
import { goalHandlers, makeGoal } from "@/test/goal-handlers";
import { ledgerHandlers, scenarios } from "@/test/handlers";
import { healthHandlers, makeFailedJob, withFailedJobs } from "@/test/health-handlers";
import { importHandlers } from "@/test/import-handlers";
import { instrumentHandlers, makeInstrument } from "@/test/instrument-handlers";
import { journalHandlers, makeEntry } from "@/test/journal-handlers";
import { COMPLETE_PROFILE, onboardingHandlers } from "@/test/onboarding-handlers";
import { makePrice, priceHandlers } from "@/test/price-handlers";
import { privacyHandlers, READY } from "@/test/privacy-handlers";
import { makeDevice, pushHandlers } from "@/test/push";
import { prepareDevice } from "@/test/queue";
import { jobAfter, jobEvents, makeDecision, makeRecommendation, RECOMMENDATION_ID, recommendationHandlers } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { completedReview, makeReview, reviewHandlers } from "@/test/review-handlers";
import { holding, scenarioHandlers } from "@/test/scenario-handlers";
import { securityHandlers } from "@/test/security-handlers";
import { server } from "@/test/server";
import { settingsHandlers } from "@/test/settings-handlers";
import { makeNotification, makeWatched, watchlistHandlers } from "@/test/watchlist-handlers";

installFakeEventSource();

const otherId = "00000000-0000-4000-8000-000000000777";
const funds = [makeInstrument(), makeInstrument({ id: otherId, name: "Dana Kedua", symbol: "DUA" })] as const;
const [fund, other] = funds;
const review = makeReview();
const notification = makeNotification();
const thread = makeThread();
const recommendation = makeRecommendation({ reviewOn: shiftDate(90) });
const job = jobAfter(jobEvents("data", "eligibility"));
const seen = fieldsOfTransaction(subscription);
const conflict: SyncConflict = {
  id: "00000000-0000-4000-8000-000000000778", entityId: subscription.id, createdAt: "2026-12-24T03:00:00.000Z", entity: "transaction",
  device: { ...seen, grossAmount: "250000" }, base: seen, server: { ...subscription, version: 2, grossAmount: "210000.00" },
};

/** An account with something on every page. The first handler that knows an address answers. */
const filled = (): HttpHandler[] => [
  ...securityHandlers({ passkeys: [{ id: "1", name: "Laptop", createdAt: "2026-12-20T03:00:00.000Z" }] }).handlers,
  comparisonHandler({ instruments: [...funds] }),
  ...priceHandlers({ instruments: [...funds] }, { history: [makePrice(fund.id, shiftDate(-1), "1618.67"), makePrice(fund.id, shiftDate(-8), "1601")] }).handlers,
  ...instrumentHandlers([...funds]).handlers,
  ...watchlistHandlers({ instruments: [...funds], items: [makeWatched(other, { reviewOn: shiftDate(3) })], notifications: [notification] }).handlers,
  ...conflictHandlers([conflict]).handlers,
  ...privacyHandlers({ export: READY }).handlers,
  ...recommendationHandlers({ jobs: [job], recommendations: [recommendation], decisions: [makeDecision()] }).handlers,
  ...behaviorHandlers({ signals: [makeSignal()] }).handlers,
  ...reviewHandlers([review, completedReview()]).handlers,
  ...journalHandlers([makeEntry({ emotion: "calm", expectation: "Naik 5%." })]).handlers,
  ...importHandlers().handlers,
  ...scenarioHandlers({ cash: "1000000", holdings: [holding(1, "Saham Nusantara", "equity", "10000000")], goals: [], profile: null }).handlers,
  ...healthHandlers({ system: withFailedJobs(makeFailedJob()) }).handlers,
  ...pushHandlers({ devices: [makeDevice("laptop")] }).handlers,
  ...goalHandlers([makeGoal()]).handlers,
  ...onboardingHandlers({ consents: ["privacy_notice", "disclaimer", "ai_processing"], profile: COMPLETE_PROFILE, step: "confirmation", completed: true }).handlers,
  ...settingsHandlers({ threads: [thread] }).handlers,
  ...ledgerHandlers({ summary, transactions: [subscription, deposit], instruments: [moneyMarketFund] }),
];

/** Signed in for the first time: nothing was written down yet. */
const empty = (): HttpHandler[] => [
  ...securityHandlers().handlers, comparisonHandler({ instruments: [] }), ...priceHandlers({ instruments: [] }).handlers, ...instrumentHandlers().handlers, ...watchlistHandlers().handlers, ...conflictHandlers().handlers,
  ...privacyHandlers().handlers, ...recommendationHandlers().handlers, ...behaviorHandlers().handlers, ...reviewHandlers().handlers, ...journalHandlers().handlers, ...importHandlers().handlers,
  ...scenarioHandlers({ cash: "0", holdings: [], goals: [], profile: null }).handlers, ...healthHandlers().handlers, ...pushHandlers().handlers, ...goalHandlers().handlers, ...settingsHandlers().handlers, ...scenarios.empty(),
];

/** Nothing but the session answers. */
const broken = (): HttpHandler[] => {
  const [session] = authHandlers({ signedIn: true }).handlers.filter(({ info }) => info.header.includes("get-session"));
  return [session!, http.all("*/api/auth/*", () => HttpResponse.json(null, { status: 500 })), ...scenarios.broken()];
};

/**
 * Where each page is, what it only shows with data, and what it says when the API fails (an alert, unless it says so in its own words).
 * Neither is there for a page that needs nothing from the API.
 */
const PAGES: Record<string, { address: string; shows?: string | RegExp; fails?: string | false }> = {
  "": { address: "/" },
  login: { address: "/login" },
  offline: { address: "/offline" },
  "account-deletion": { address: "/account-deletion" },
  onboarding: { address: "/onboarding", shows: "Mulai dengan kendali yang jelas." },
  "(product)/dashboard": { address: "/dashboard", shows: moneyMarketFund.name },
  "(product)/portfolio": { address: "/portfolio", shows: moneyMarketFund.name },
  "(product)/portfolio/import": { address: "/portfolio/import", shows: /CSV/ },
  "(product)/portfolio/scenarios": { address: "/portfolio/scenarios", shows: "Bagaimana kalau…" },
  "(product)/recommendations": { address: "/recommendations", shows: recommendation.summary },
  "(product)/recommendations/new": { address: "/recommendations/new", shows: "Nominal" },
  "(product)/recommendations/offline": { address: `/recommendations/${RECOMMENDATION_ID}` },
  "(product)/recommendations/[id]": { address: `/recommendations/${RECOMMENDATION_ID}`, shows: recommendation.summary },
  "(product)/recommendations/requests/[id]": { address: `/recommendations/requests/${job.id}`, shows: /Tahap 2 dari 6/ },
  "(product)/explore": { address: "/explore", shows: other.name },
  "(product)/explore/import": { address: "/explore/import", shows: /CSV/, fails: false },
  "(product)/explore/compare": { address: `/explore/compare?ids=${fund.id},${other.id}`, shows: other.name },
  "(product)/explore/[id]": { address: `/explore/${fund.id}`, shows: fund.name },
  "(product)/goals": { address: "/goals", shows: makeGoal().name },
  "(product)/assistant": { address: `/assistant?thread=${thread.id}`, shows: thread.title },
  "(product)/behavior": { address: "/behavior?tab=patterns", shows: makeSignal().summary },
  "(product)/behavior/reviews/[id]": { address: `/behavior/reviews/${review.id}`, shows: review.reasoning! },
  "(product)/learn": { address: "/learn" },
  "(product)/notifications/[id]": { address: `/notifications/${notification.id}`, fails: "Notifikasi belum dapat dibuka" },
  "(product)/sync": { address: "/sync", shows: "Pilih versi", fails: false },
  "(product)/sync/conflicts/[id]": { address: `/sync/conflicts/${conflict.id}`, shows: "Versi perangkat" },
  "(product)/system-health": { address: "/system-health", shows: "EODHD", fails: "Database tidak tersambung" },
  "(product)/settings": { address: "/settings", shows: "terpakai", fails: "Keadaannya sekarang belum bisa dimuat." },
  "(product)/settings/ai": { address: "/settings/ai", shows: "Contoh 1" },
  "(product)/settings/data-sources": { address: "/settings/data-sources", shows: "Harga yang perlu dilihat" },
  "(product)/settings/finances": { address: "/settings/finances", shows: "Riwayat" },
  "(product)/settings/limits": { address: "/settings/limits", shows: "Per kelas aset" },
  "(product)/settings/notifications": { address: "/settings/notifications", shows: "Yang dikirim" },
  "(product)/settings/privacy": { address: "/settings/privacy", shows: "Disetujui" },
  "(product)/settings/privacy/delete-account": { address: "/settings/privacy/delete-account", shows: "Yang dihapus" },
  "(product)/settings/risk-profile": { address: "/settings/risk-profile", shows: "Riwayat" },
  "(product)/settings/security": { address: "/settings/security", shows: "Laptop" },
};

type PageModule = { default: (props: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) => React.ReactNode | Promise<React.ReactNode>; metadata?: Metadata };

const routes = readdirSync("app", { recursive: true, encoding: "utf8" }).filter((path) => /(^|\/)page\.tsx$/.test(path)).map((path) => path.replace(/\/?page\.tsx$/, "")).sort();

async function open(route: string, address: string) {
  window.history.replaceState(null, "", address);
  const { default: Page, metadata } = await import(/* @vite-ignore */ `./${route}/page.tsx`) as PageModule;
  const page = await Page({ params: Promise.resolve({ id: window.location.pathname.split("/").at(-1)! }), searchParams: Promise.resolve({}) });
  // As the layout of the whole app does. The landing page takes its title from there too.
  document.documentElement.lang = "id";
  document.title = typeof metadata?.title === "string" ? metadata.title : route === "" ? "Iuno" : "";
  renderPage(route.startsWith("(product)") ? <AppShell>{page}</AppShell> : <>{page}</>, { landmark: false });
  // The page of a notification stays a skeleton until the next page is there.
  await waitFor(() => { if (window.location.pathname + window.location.search === address) expect(document.querySelector("[aria-busy='true']")).toBeNull(); });
}

beforeEach(prepareDevice);

it("knows every page, so that a new one is checked too", () => {
  expect(Object.keys(PAGES).sort()).toEqual(routes);
});

describe.each(Object.entries(PAGES))("the page %j has no accessibility problems", (route, { address, shows, fails }) => {
  const check = async (expectation: (main: Element) => void = () => {}) => {
    await open(route, address);
    await waitFor(() => expectation(document.querySelector("main")!));
    await expectNoAxeViolations(document.documentElement);
  };

  it("with something in it", async () => {
    server.use(...filled());
    if (route === "login") server.use(...authHandlers().handlers);
    if (route === "onboarding") server.use(...onboardingHandlers().handlers);
    await check((main) => { if (shows) expect(main).toHaveTextContent(shows); });
  });

  it("without any data", async () => {
    server.use(...empty());
    await check();
  });

  it("while the API fails", async () => {
    server.use(...broken());
    await check((main) => {
      if (typeof fails === "string") expect(main).toHaveTextContent(fails);
      else if (shows && fails !== false) expect(main.querySelector("[role='alert']")).not.toBeNull();
    });
  });
});
