import type { Notification } from "@iuno/contracts";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveFor } from "@/lib/auth/leave";
import { primaryNavigation, secondaryNavigation } from "@/lib/navigation";
import { authHandlers, OWNER } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { moneyMarketFund } from "@/test/fixtures";
import { scenarios } from "@/test/handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { makeNotification, watchlistHandlers } from "@/test/watchlist-handlers";
import { AppShell } from "./app-shell";
import { initialsOf } from "./profile-menu";

vi.mock("@/lib/auth/leave");

const sidebar = () => within(screen.getByRole("navigation", { name: "Navigasi produk" }));
const bottomBar = () => within(screen.getByRole("navigation", { name: "Navigasi mobile" }));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const address = () => window.location.pathname + window.location.search + window.location.hash;

async function renderShell(pathname = "/dashboard") {
  window.history.replaceState(null, "", pathname);
  const auth = authHandlers({ signedIn: true });
  server.use(...auth.handlers);
  const view = renderPage(<AppShell><h1>Isi halaman</h1></AppShell>, { landmark: false });
  await screen.findByText(OWNER.name);
  return { user: userEvent.setup(), auth: auth.state, ...view };
}

// jsdom cannot follow links; the shell only has to react to the click.
const stayOnPage = (event: Event) => event.preventDefault();
beforeEach(() => {
  vi.mocked(leaveFor).mockClear();
  document.addEventListener("click", stayOnPage);
});
afterEach(() => document.removeEventListener("click", stayOnPage));

describe("navigation", () => {
  it("links to every page and shows the page content", async () => {
    await renderShell();
    for (const { label, href } of primaryNavigation) expect(sidebar().getByRole("link", { name: label })).toHaveAttribute("href", href);
    expect(within(screen.getByRole("main")).getByRole("heading", { name: "Isi halaman" })).toBeInTheDocument();
  });

  it.each(["/portfolio", "/portfolio/detail"])("marks only Portofolio as current on %s", async (pathname) => {
    await renderShell(pathname);
    for (const navigation of [sidebar(), bottomBar()]) {
      const current = navigation.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
      expect(current.map((link) => link.getAttribute("href"))).toEqual(["/portfolio"]);
    }
  });

  it.each([
    ["/dashboard", "", "/dashboard"],
    // The new entry belongs to the list that is open, and to its goal.
    ["/portfolio?tab=transactions&goal=1#transactions", "tab=transactions&goal=1&", "/portfolio"],
  ])("offers to record a transaction from %s", async (address_, kept, path) => {
    const { user } = await renderShell(address_);
    const links = screen.getAllByRole("link", { name: "Catat transaksi" });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveAttribute("href", "/portfolio?add=transaction");
    await user.click(links[0]!);
    expect(address()).toBe(path === "/portfolio" ? `/portfolio?${kept}add=transaction#transactions` : path);
  });

  it("lets the keyboard skip the menu", async () => {
    const { user } = await renderShell();
    await user.tab();
    expect(screen.getByRole("link", { name: "Lewati ke isi halaman" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("starts at the new page when the link that opened it is gone, and leaves the focus alone otherwise", async () => {
    await renderShell();
    act(() => { window.history.pushState(null, "", "/goals"); });
    await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
    sidebar().getByRole("link", { name: "Portofolio" }).focus();
    act(() => { window.history.pushState(null, "", "/portfolio"); });
    await waitFor(() => expect(sidebar().getByRole("link", { name: "Portofolio" })).toHaveAttribute("aria-current", "page"));
    expect(sidebar().getByRole("link", { name: "Portofolio" })).toHaveFocus();
  });

  it("has no detectable accessibility problems", async () => {
    const { container } = await renderShell();
    await expectNoAxeViolations(container);
  });
});

describe("drawer", () => {
  async function openDrawer() {
    const view = await renderShell();
    button("Menu").focus();
    await view.user.keyboard("{Enter}");
    return { ...view, drawer: await screen.findByRole("dialog", { name: "Menu" }) };
  }

  it("keeps the focus inside", async () => {
    const { user, drawer } = await openDrawer();
    expect(drawer).toContainElement(document.activeElement as HTMLElement);
    const seen = new Set<Element | null>();
    for (let step = 0; step < 15; step += 1) {
      await user.tab();
      expect(drawer).toContainElement(document.activeElement as HTMLElement);
      seen.add(document.activeElement);
    }
    // Every link, the profile, and the close button had a turn.
    expect(seen.size).toBe(primaryNavigation.length + 2);
    await user.tab({ shift: true });
    expect(drawer).toContainElement(document.activeElement as HTMLElement);
  });

  it("closes with Escape and gives the focus back", async () => {
    const { user } = await openDrawer();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(button("Menu")).toHaveFocus();
  });

  it("closes when a page is chosen, also from the profile menu", async () => {
    const { user, drawer } = await openDrawer();
    await user.click(within(drawer).getByRole("link", { name: "Tujuan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(button("Menu"));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: new RegExp(OWNER.name) }));
    await user.click(await screen.findByRole("menuitem", { name: "Pengaturan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("has no detectable accessibility problems", async () => {
    const { drawer } = await openDrawer();
    await expectNoAxeViolations(drawer);
  });
});

describe("profile menu", () => {
  it("shows who is signed in", async () => {
    await renderShell();
    expect(button(new RegExp(OWNER.name))).toHaveTextContent(OWNER.email);
  });

  it.each([["Siti Nur Aini", "SN"], ["budi", "B"], ["  Élodie   😀 ", "É😀"], ["", ""]])("shortens %j to %j", (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });

  it("works with the keyboard and gives the focus back", async () => {
    const { user } = await renderShell("/settings");
    const trigger = button(new RegExp(OWNER.name));
    trigger.focus();
    await user.keyboard("{Enter}");

    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual([...secondaryNavigation.map(({ label }) => label), "Keluar"]);
    expect(items[0]).toHaveAttribute("href", "/settings");
    expect(items[0]).toHaveAttribute("aria-current", "page");
    expect(items[0]).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(items[1]).toHaveFocus();
    await expectNoAxeViolations(screen.getByRole("menu"));

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it("ends the session before leaving", async () => {
    const { user, auth } = await renderShell();
    await user.click(button(new RegExp(OWNER.name)));
    await user.click(await screen.findByRole("menuitem", { name: "Keluar" }));
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/login"));
    expect(auth.signedIn).toBe(false);
  });

  it("does not pretend to be signed out when it failed", async () => {
    const { user } = await renderShell();
    server.use(http.post("*/api/auth/sign-out", () => HttpResponse.error()));
    await user.click(button(new RegExp(OWNER.name)));
    await user.click(await screen.findByRole("menuitem", { name: "Keluar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Belum berhasil keluar");
    expect(leaveFor).not.toHaveBeenCalled();
  });

  it("invents no name when the account cannot be loaded", async () => {
    server.use(http.get("*/api/auth/get-session", () => HttpResponse.error()));
    renderPage(<AppShell>Isi</AppShell>, { landmark: false });
    expect(await screen.findByText("Akun belum dapat dimuat")).toBeInTheDocument();
    expect(screen.getByText("Akun", { selector: "button strong" })).toBeInTheDocument();
  });
});

describe("search", () => {
  const palette = () => screen.queryByRole("dialog", { name: "Cari" });
  const results = () => screen.getAllByRole("option").map((option) => option.textContent);

  it("opens with Ctrl+K, finds a page, and goes there", async () => {
    const { user } = await renderShell();
    await user.keyboard("{Control>}k{/Control}");
    expect(await screen.findByRole("combobox", { name: "Cari halaman atau instrumen" })).toHaveFocus();
    await expectNoAxeViolations(palette()!);

    await user.keyboard("kesehatan");
    expect(results()).toEqual(["Kesehatan sistem"]);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(palette()).toBeNull());
    expect(address()).toBe("/system-health");
  });

  it("moves with the arrows, and Escape gives the focus back", async () => {
    const { user } = await renderShell();
    await user.click(button("Cari"));
    const selected = () => screen.getAllByRole("option").find((option) => option.getAttribute("aria-selected") === "true")?.textContent;
    await waitFor(() => expect(selected()).toBe(primaryNavigation[0]!.label));
    await user.keyboard("{ArrowDown}");
    expect(selected()).toBe(primaryNavigation[1]!.label);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(palette()).toBeNull());
    expect(button("Cari")).toHaveFocus();
    expect(address()).toBe("/dashboard");
  });

  it("finds an instrument by name", async () => {
    const { user } = await renderShell();
    await user.click(button("Cari"));
    await screen.findByRole("option", { name: new RegExp(moneyMarketFund.name) });
    await user.keyboard(moneyMarketFund.name);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(address()).toBe(`/explore/${moneyMarketFund.id}`));
  });

  it("says when nothing matches", async () => {
    const { user } = await renderShell();
    await user.click(button("Cari"));
    await user.keyboard("zzzz");
    expect(await screen.findByText("Tidak ada halaman atau instrumen yang cocok.")).toBeInTheDocument();
  });

  it("still finds pages without the instruments", async () => {
    const { user } = await renderShell();
    server.use(...scenarios.unavailable());
    await user.click(button("Cari"));
    expect(await screen.findByText(/Instrumen belum dapat dimuat/)).toBeInTheDocument();
    expect(results()).toContain("Portofolio");
  });

  it("does not cover another dialog", async () => {
    const { user } = await renderShell();
    const other = document.body.appendChild(document.createElement("dialog"));
    other.open = true;
    await user.keyboard("{Control>}k{/Control}");
    expect(palette()).toBeNull();
    other.remove();
  });
});

describe("notifications", () => {
  it("are honestly empty, without an unread mark", async () => {
    const { user } = await renderShell();
    expect(button("Notifikasi").querySelector("[data-slot='unread']")).toBeNull();
    await user.click(button("Notifikasi"));
    const panel = await screen.findByRole("dialog", { name: "Notifikasi" });
    expect(panel).toHaveTextContent("Belum ada notifikasi");
    await expectNoAxeViolations(panel);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(button("Notifikasi")).toHaveFocus();
  });

  const instrumentId = "00000000-0000-4000-8000-000000000301";
  const minutesAgo = (minutes: number) => new Date(Date.parse("2026-12-22T10:00:00.000Z") - minutes * 60_000).toISOString();
  const list = () => within(within(screen.getByRole("dialog", { name: "Notifikasi" })).getByRole("list"));
  async function openPanel(notifications: Notification[]) {
    const api = watchlistHandlers({ notifications });
    server.use(...api.handlers);
    const { user } = await renderShell();
    await user.click(await screen.findByRole("button", { name: /^Notifikasi/ }));
    await screen.findByRole("dialog", { name: "Notifikasi" });
    return { user, state: api.state };
  }

  it("shows the newest first and counts what is unread", async () => {
    const { user } = await openPanel([makeNotification({ instrumentId }), makeNotification({ title: "Saatnya meninjau", type: "review_due", createdAt: minutesAgo(5), readAt: minutesAgo(1) })]);
    expect(button("Notifikasi, 1 belum dibaca")).toHaveTextContent("1");
    const [first, second] = list().getAllByRole("listitem");
    expect(first).toHaveTextContent("Target harga tercapai, belum dibacaHarga Bank Contoh Rp8.900 pada 22 Desember 2026. Targetmu Rp9.000 atau kurang.22 Des 2026, 17.00 WIB");
    expect(second).toHaveTextContent(/^Saatnya meninjauHarga/);
    await expectNoAxeViolations(screen.getByRole("dialog"));

    await user.click(list().getByRole("link", { name: /^Target harga/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(button("Notifikasi").querySelector("[data-slot='unread']")).toBeNull());
  });

  it("links to the instrument it is about, or to all that are watched", async () => {
    await openPanel([makeNotification({ instrumentId }), makeNotification({ createdAt: minutesAgo(5) })]);
    expect(list().getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([`/explore/${instrumentId}`, "/explore?tab=watchlist"]);
  });

  it("leads from a decision that is due to where it is reviewed", async () => {
    await openPanel([makeNotification({ type: "decision_review_due", title: "Saatnya meninjau keputusanmu", instrumentId })]);
    expect(list().getByRole("link")).toHaveAttribute("href", "/behavior?tab=reviews");
  });

  it("leads to what is sent to the devices", async () => {
    const { user } = await openPanel([]);
    const link = screen.getByRole("link", { name: "Atur notifikasi ke perangkat" });
    expect(link).toHaveAttribute("href", "/settings/notifications");
    await user.click(link);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("marks everything up to the newest one on screen as read", async () => {
    const { user, state } = await openPanel([makeNotification(), makeNotification({ createdAt: minutesAgo(5) })]);
    await screen.findByRole("button", { name: "Notifikasi, 2 belum dibaca" });
    // This one arrives while the user is reading.
    state.notifications.unshift(makeNotification({ title: "Baru saja", createdAt: minutesAgo(-5) }));
    await user.click(button("Tandai semua dibaca"));
    expect(await screen.findByRole("button", { name: "Notifikasi, 1 belum dibaca" })).toBeInTheDocument();
    expect(list().getAllByText(/belum dibaca/)).toHaveLength(1);
    expect(list().getAllByRole("listitem")[0]).toHaveTextContent("Baru saja, belum dibaca");
  });

  it("loads older ones on request, and shortens a large count", async () => {
    const { user } = await openPanel(Array.from({ length: 12 }, (_, index) => makeNotification({ createdAt: minutesAgo(index) })));
    expect(await screen.findByRole("button", { name: "Notifikasi, 12 belum dibaca" })).toHaveTextContent("9+");
    expect(list().getAllByRole("listitem")).toHaveLength(10);
    await user.click(button("Muat yang lebih lama"));
    await waitFor(() => expect(list().getAllByRole("listitem")).toHaveLength(12));
    expect(screen.queryByRole("button", { name: "Muat yang lebih lama" })).toBeNull();
  });

  it("says that it could not load or mark them", async () => {
    server.use(http.get("*/v1/notifications", () => HttpResponse.error()));
    const { user } = await renderShell();
    await user.click(button("Notifikasi"));
    expect(await screen.findByText("Notifikasi belum dapat dimuat")).toBeInTheDocument();
    expect(screen.queryByText("Belum ada notifikasi")).toBeNull();

    server.use(...watchlistHandlers({ notifications: [makeNotification()] }).handlers);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Coba lagi" }));
    await screen.findByRole("button", { name: "Notifikasi, 1 belum dibaca" });
    server.use(http.post("*/v1/notifications/read", () => HttpResponse.error()));
    await user.click(button("Tandai semua dibaca"));
    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("Belum ditandai dibaca.");
    expect(button("Notifikasi, 1 belum dibaca")).toBeInTheDocument();
  });
});

describe("service status", () => {
  it("says what was checked and when", async () => {
    await renderShell();
    const status = (await screen.findByText("Layanan terhubung")).parentElement!;
    expect(status).toHaveTextContent(/Dicek .*WIB/);
  });

  it.each([
    ["the database is down", scenarios.unavailable, "Database tidak tersambung"],
    ["the API is down", () => [http.get("*/v1/ready", () => new HttpResponse("Internal Server Error", { status: 500 }))], "Layanan tidak tersambung"],
    ["the connection is gone", scenarios.offline, "Layanan tidak tersambung"],
    ["it asked too often", scenarios.rateLimited, "Status belum diketahui"],
  ])("tells when %s", async (_name, handlers, text) => {
    const { queryClient } = await renderShell();
    await screen.findByText("Layanan terhubung");
    server.use(...handlers());
    await act(() => queryClient.refetchQueries({ queryKey: ["service-status"] }));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByText("Layanan terhubung")).toBeNull();
  });
});
