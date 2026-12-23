import { act, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useFocusAfterRender } from "./use-focus-after-render";

const find = (name: string) => () => screen.queryByRole("button", { name });
const setUp = () => renderHook(() => useFocusAfterRender());

describe("useFocusAfterRender", () => {
  it("focuses what is on the page already", () => {
    render(<button type="button">First</button>);
    const { result } = setUp();
    act(() => result.current(find("First")));
    expect(find("First")()).toHaveFocus();
  });

  it("waits for what comes later, however long that takes", async () => {
    const { result, rerender } = setUp();
    act(() => result.current(find("Late")));
    await new Promise((resolve) => setTimeout(resolve, 50));
    render(<button type="button">Late</button>);
    rerender();
    expect(find("Late")()).toHaveFocus();
  });

  it("moves the focus once", () => {
    render(<button type="button">First</button>);
    const { result, rerender } = setUp();
    const look = vi.fn(find("First"));
    act(() => result.current(look));
    act(() => find("First")()?.blur());
    rerender();
    expect(document.body).toHaveFocus();
    expect(look).toHaveBeenCalledTimes(1);
  });
});
