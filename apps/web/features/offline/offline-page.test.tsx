import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { reloadPage } from "@/lib/reload";
import { expectNoAxeViolations } from "@/test/axe";
import { OfflinePage } from "./offline-page";

vi.mock("@/lib/reload", () => ({ reloadPage: vi.fn() }));
afterEach(() => { vi.mocked(reloadPage).mockClear(); });

it("says what is wrong and which pages do open", async () => {
  const { container } = render(<OfflinePage />);
  expect(screen.getByRole("heading", { level: 1, name: "Halaman ini butuh koneksi" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Buka Ringkasan" })).toHaveAttribute("href", "/dashboard");
  await expectNoAxeViolations(container);
  await userEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
  expect(reloadPage).toHaveBeenCalledOnce();
});

it("tries again by itself when the connection is back", () => {
  render(<OfflinePage />);
  window.dispatchEvent(new Event("online"));
  expect(reloadPage).toHaveBeenCalledOnce();
});
