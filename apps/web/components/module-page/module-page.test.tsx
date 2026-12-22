import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import SystemHealthPage from "@/app/(product)/system-health/page";

it("never passes its made-up numbers off as real", () => {
  render(<SystemHealthPage />);
  expect(screen.getByRole("note")).toHaveTextContent("bukan datamu");
});
