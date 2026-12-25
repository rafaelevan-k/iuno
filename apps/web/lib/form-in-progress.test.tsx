import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it } from "vitest";
import { isFormInProgress, watchForms } from "./form-in-progress";

let stop: () => void;
beforeEach(() => { stop = watchForms(); });
afterEach(() => stop());

const show = (inForm: React.ReactNode, role?: string) => render(<form role={role} onSubmit={(event) => event.preventDefault()}><input aria-label="Isian" />{inForm}<button>Simpan</button></form>);

it("counts a form from the first letter until it is sent", async () => {
  const user = userEvent.setup();
  show(null);
  expect(isFormInProgress()).toBe(false);
  await user.type(screen.getByLabelText("Isian"), "a");
  expect(isFormInProgress()).toBe(true);
  await user.click(screen.getByRole("button", { name: "Simpan" }));
  expect(isFormInProgress()).toBe(false);
  await user.type(screen.getByLabelText("Isian"), "b");
  expect(isFormInProgress()).toBe(true);
});

it.each([["a wrong field", <input key="wrong" aria-label="Lain" aria-invalid="true" />], ["an error", <p key="error" role="alert">Belum tersimpan</p>]])("still counts one that was sent and shows %s", async (_, problem) => {
  const user = userEvent.setup();
  show(problem);
  await user.type(screen.getByLabelText("Isian"), "a{Enter}");
  expect(isFormInProgress()).toBe(true);
});

it("forgets a form that is closed", async () => {
  const { unmount } = show(null);
  await userEvent.type(screen.getByLabelText("Isian"), "a");
  act(unmount);
  expect(isFormInProgress()).toBe(false);
});

it("does not mind a filter", async () => {
  show(null, "search");
  await userEvent.type(screen.getByLabelText("Isian"), "a");
  expect(isFormInProgress()).toBe(false);
});
