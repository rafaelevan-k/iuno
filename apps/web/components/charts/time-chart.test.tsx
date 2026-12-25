import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChartLine } from "./chart-lines";
import TimeChart from "./time-chart";

type Point = { time: number; one: number | null; other: number };
const day = (date: number, one: number | null, other: number): Point => ({ time: Date.UTC(2026, 11, date), one, other });
const lines = [{ key: "one", label: "Satu", color: "blue" }, { key: "other", label: "Lain", color: "gray", dash: "5 5" }] as const satisfies ChartLine<keyof Point>[];
const describePoint = ({ time, one }: Point) => <p>{new Date(time).getUTCDate()} Des: {one ?? "kosong"}</p>;

// Nothing has a size in jsdom, and a chart without one is not drawn.
beforeEach(() => {
  for (const [name, size] of [["clientWidth", 600], ["clientHeight", 288]] as const) vi.spyOn(Element.prototype, name, "get").mockReturnValue(size);
});
afterEach(() => vi.restoreAllMocks());

async function draw(points: Point[]) {
  const { container } = render(<TimeChart label="Dua garis" points={points} lines={lines} describe={describePoint} />);
  await waitFor(() => expect(container.querySelectorAll("path.recharts-line-curve")).toHaveLength(2));
  return container;
}

describe("the time chart", () => {
  it("draws lines that differ by more than color", async () => {
    const container = await draw([day(1, 10, 5), day(2, 20, 5), day(3, null, 8)]);
    const [one, other] = container.querySelectorAll("path.recharts-line-curve");
    expect(one).not.toHaveAttribute("stroke-dasharray", "5 5");
    expect(other).toHaveAttribute("stroke-dasharray", "5 5");
    // The first line ends where its numbers do.
    expect(one?.getAttribute("d")?.match(/[ML]/g)).toHaveLength(2);
    expect(container.querySelector(".recharts-reference-line")).toBeNull();
  });

  it("shows where zero is once something is below it", async () => {
    expect((await draw([day(1, 10, -5), day(2, 20, 5)])).querySelector(".recharts-reference-line")).not.toBeNull();
  });

  it("leaves out a label inside the chart that a line would run through", async () => {
    const labels = async (one: number) => {
      const { container, unmount } = render(<TimeChart label="Dari tepi ke tepi" points={[day(1, one, 100), day(2, 90, 100)]} lines={lines} describe={describePoint} surface={() => 0} />);
      await waitFor(() => expect(container.querySelectorAll("path.recharts-line-curve")).toHaveLength(2));
      const shown = [...container.querySelectorAll("text")].map((label) => label.textContent).filter((text) => /^\d+$/.test(text));
      unmount();
      return shown;
    };
    expect(await labels(45)).toEqual(["0", "25", "50", "75", "100"]);
    expect(await labels(51)).toEqual(["0", "25", "75", "100"]);
  });

  it("lets the arrow keys move from day to day", async () => {
    const container = await draw([day(1, 10, 5), day(2, 20, 5), day(3, null, 8)]);
    const user = userEvent.setup();
    await user.tab();
    expect(container.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toHaveAccessibleName("Dua garis");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("1 Des: 10"));
    await user.keyboard("{ArrowRight}{ArrowRight}");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("3 Des: kosong"));
    act(() => { (document.activeElement as HTMLElement | SVGElement).blur(); });
  });
});
