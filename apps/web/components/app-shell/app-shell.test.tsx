import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { primaryNavigation, secondaryNavigation } from "@/lib/navigation";
import { expectNoAxeViolations } from "@/test/axe";
import { AppShell } from "./app-shell";

const route = vi.hoisted(() => ({ pathname: "/dashboard" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));

const sidebar = () => within(screen.getByRole("navigation", { name: "Navigasi produk" }));
const bottomBar = () => within(screen.getByRole("navigation", { name: "Navigasi mobile" }));
const menuButton = () => screen.getByRole("button", { name: "Buka navigasi" });

/** The drawer has a close button and a backdrop; only the backdrop comes and goes. */
const closeButtons = () => screen.getAllByRole("button", { name: "Tutup navigasi" });

function renderShell(pathname = "/dashboard") {
  route.pathname = pathname;
  return render(<AppShell><h1>Isi halaman</h1></AppShell>);
}

describe("AppShell", () => {
  // jsdom cannot follow links; the shell only has to react to the click.
  const stayOnPage = (event: Event) => event.preventDefault();
  beforeEach(() => document.addEventListener("click", stayOnPage));
  afterEach(() => document.removeEventListener("click", stayOnPage));

  it("links to every page and shows the page content", () => {
    renderShell();

    for (const { label, href } of primaryNavigation) expect(sidebar().getByRole("link", { name: label })).toHaveAttribute("href", href);
    const settings = within(screen.getByRole("navigation", { name: "Navigasi pengaturan" }));
    for (const { label, href } of secondaryNavigation) expect(settings.getByRole("link", { name: label })).toHaveAttribute("href", href);
    expect(within(screen.getByRole("main")).getByRole("heading", { name: "Isi halaman" })).toBeInTheDocument();
  });

  it.each(["/portfolio", "/portfolio/detail"])("marks only Portofolio as current on %s", (pathname) => {
    renderShell(pathname);

    for (const navigation of [sidebar(), bottomBar()]) {
      const current = navigation.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
      expect(current.map((link) => link.getAttribute("href"))).toEqual(["/portfolio"]);
    }
  });

  it("opens the drawer, then closes it with the close button or the backdrop", async () => {
    const user = userEvent.setup();
    renderShell();
    expect(menuButton()).toHaveAttribute("aria-expanded", "false");
    expect(closeButtons()).toHaveLength(1);

    for (const index of [0, 1]) {
      await user.click(menuButton());
      expect(menuButton()).toHaveAttribute("aria-expanded", "true");
      expect(closeButtons()).toHaveLength(2);

      await user.click(closeButtons()[index]!);
      expect(menuButton()).toHaveAttribute("aria-expanded", "false");
      expect(closeButtons()).toHaveLength(1);
    }
  });

  it("closes the drawer when a page is chosen", async () => {
    const user = userEvent.setup();
    renderShell();

    await user.click(menuButton());
    await user.click(sidebar().getByRole("link", { name: "Tujuan" }));

    expect(menuButton()).toHaveAttribute("aria-expanded", "false");
  });

  it("has no detectable accessibility problems, open or closed", async () => {
    const user = userEvent.setup();
    const { container } = renderShell();
    await expectNoAxeViolations(container);

    await user.click(menuButton());
    await expectNoAxeViolations(container);
  });
});
