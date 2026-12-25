import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { reportAnswer, reportNoAnswer } from "@/lib/offline/connection";
import { StepActions } from "./step-actions";

afterEach(() => act(reportAnswer));

it("says that saving needs a connection before the user finds out", () => {
  render(<StepActions pending={false}><button type="button">Simpan</button></StepActions>);
  expect(screen.queryByRole("status")).toBeNull();
  act(reportNoAnswer);
  expect(screen.getByRole("status")).toHaveTextContent("Menyimpan butuh koneksi");
  act(reportAnswer);
  expect(screen.queryByRole("status")).toBeNull();
});
