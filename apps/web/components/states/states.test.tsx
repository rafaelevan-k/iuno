import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ProductError from "@/app/(product)/error";
import NotFound from "@/app/not-found";
import { expectNoAxeViolations } from "@/test/axe";
import { PageSkeleton, type SkeletonShape } from "./page-skeleton";
import { ErrorState } from "./page-states";

describe("page states", () => {
  it("cannot be retried twice at once", () => {
    render(<ErrorState title="Gagal" description="Coba lagi nanti." onRetry={() => {}} retrying />);
    expect(screen.getByRole("button", { name: "Memuat…" })).toBeDisabled();
  });

  it("announces loading for every page shape", async () => {
    const shapes: SkeletonShape[] = ["dashboard", "list", "detail", "chat"];
    const { container } = render(shapes.map((shape) => <PageSkeleton key={shape} shape={shape} />));
    expect(screen.getAllByRole("status").map((status) => status.textContent)).toEqual(shapes.map(() => "Memuat data…"));
    await expectNoAxeViolations(container);
  });

  it("offers a retry when a page crashes, without showing internals", async () => {
    const retry = vi.fn();
    const { container } = render(<main><ProductError error={new Error("select * from users")} retry={retry} /></main>);
    expect(screen.getByRole("alert")).not.toHaveTextContent("select");
    await expectNoAxeViolations(container);
    await userEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("leads out of an unknown address", async () => {
    const { container } = render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buka Ringkasan" })).toHaveAttribute("href", "/dashboard");
    await expectNoAxeViolations(container);
  });
});
