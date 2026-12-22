import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { Confidence, SourceFreshness, StatusBadge, type DataStatus } from "./status";
import { DateTime, Money, Percent, Quantity } from "./values";

describe("values", () => {
  it("says a missing value is missing, and never shows zero", () => {
    const { container } = render(<><Money value={null} /><Percent value={undefined} /><Quantity value="" /><DateTime value={null} /></>);
    expect(screen.getAllByText("Tidak tersedia")).toHaveLength(4);
    expect(container).not.toHaveTextContent(/\d|Rp/);
  });

  it("colors gains and losses only when asked, and never zero", () => {
    render(<><Money signed value="12500" /><Money signed value="-12500" /><Money signed value="0" /><Money value="-300" /></>);
    expect(screen.getByText(/^\+Rp\s12\.500$/)).toHaveClass("text-positive!");
    expect(screen.getByText(/^-Rp\s12\.500$/)).toHaveClass("text-negative!");
    for (const text of [/^Rp\s0$/, /^-Rp\s300$/]) expect(screen.getByText(text).className).not.toMatch(/positive|negative/);
  });

  it("keeps the exact instant for machines", () => {
    render(<DateTime value="2026-12-31T17:00:00.000Z" />);
    expect(screen.getByText("1 Jan 2027, 00.00 WIB")).toHaveAttribute("datetime", "2026-12-31T17:00:00.000Z");
  });
});

describe("status", () => {
  it("gives every status its own words and icon", () => {
    const statuses: DataStatus[] = ["fresh", "stale", "offline", "pending-sync", "conflict", "invalid", "insufficient-data"];
    const { container } = render(statuses.map((status) => <StatusBadge key={status} status={status} />));
    const badges = [...container.querySelectorAll("[data-slot='badge']")];
    expect(new Set(badges.map((badge) => badge.textContent)).size).toBe(statuses.length);
    expect(new Set(badges.map((badge) => badge.querySelector("svg")?.innerHTML)).size).toBe(statuses.length);
  });

  it("explains confidence and source in words", async () => {
    const { container } = render(<><Confidence level="medium" reason="Data EOD lengkap, kebutuhan kas belum dikonfirmasi." /><SourceFreshness source="Bursa Efek" asOf="2026-12-20T03:00:00.000Z" status="stale" /></>);
    expect(container).toHaveTextContent("Keyakinan: Sedang");
    expect(container).toHaveTextContent("KedaluwarsaSumber: Bursa EfekData per 20 Des 2026, 10.00 WIB");
    await expectNoAxeViolations(container);
  });
});
