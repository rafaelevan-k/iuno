import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Link from "next/link";
import { useState } from "react";
import { beforeEach, expect, it } from "vitest";
import { watchHistory } from "@/lib/history-guard";
import { useUnsavedChanges } from "@/lib/unsaved-changes";
import { UnsavedChangesGuard } from "./unsaved-changes-guard";

const at = () => window.location.pathname;
const dialog = () => screen.queryByRole("dialog", { name: "Perubahanmu belum disimpan" });

function Form() {
  const [value, setValue] = useState("");
  useUnsavedChanges(value !== "");
  return <><label>Nama<input value={value} onChange={(event) => setValue(event.target.value)} /></label><Link href="/goals">Tujuan</Link><Link href="/settings#bawah">Ke bawah</Link></>;
}

function start() {
  render(<><UnsavedChangesGuard /><Form /></>);
  return userEvent.setup();
}
/** True when the browser would ask before closing the tab. */
const asksOnClose = () => !fireEvent(window, new Event("beforeunload", { cancelable: true }));

// As `instrumentation-client.ts` does before the app starts.
watchHistory();
beforeEach(() => window.history.replaceState(null, "", "/settings"));

it("stays out of the way while nothing was typed", async () => {
  const user = start();
  expect(asksOnClose()).toBe(false);
  await user.type(screen.getByLabelText("Nama"), "a");
  expect(asksOnClose()).toBe(true);
  await user.clear(screen.getByLabelText("Nama"));
  expect(asksOnClose()).toBe(false);
});

it("asks before a link leaves, and stays when the user wants to", async () => {
  const user = start();
  await user.type(screen.getByLabelText("Nama"), "a");
  await user.click(screen.getByRole("link", { name: "Tujuan" }));
  expect(dialog()).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Tetap di sini" }));
  await waitFor(() => expect(dialog()).toBeNull());
  expect(at()).toBe("/settings");
  expect(screen.getByLabelText("Nama")).toHaveValue("a");
});

it("leaves once the user gives the changes up", async () => {
  const user = start();
  await user.type(screen.getByLabelText("Nama"), "a");
  await user.click(screen.getByRole("link", { name: "Tujuan" }));
  await user.click(screen.getByRole("button", { name: "Buang perubahan" }));
  expect(at()).toBe("/goals");
  expect(asksOnClose()).toBe(false);
});

it("does not ask for another place on the same page", async () => {
  const user = start();
  await user.type(screen.getByLabelText("Nama"), "a");
  const link = screen.getByRole("link", { name: "Ke bawah" });
  link.addEventListener("click", (event) => event.preventDefault());
  await user.click(link);
  expect(dialog()).toBeNull();
});

it("asks before the back button leaves", async () => {
  window.history.pushState(null, "", "/settings/limits");
  const user = start();
  await user.type(screen.getByLabelText("Nama"), "a");
  window.history.back();
  expect(await screen.findByRole("dialog", { name: "Perubahanmu belum disimpan" })).toBeVisible();
  await waitFor(() => expect(at()).toBe("/settings/limits"));
  await user.click(screen.getByRole("button", { name: "Buang perubahan" }));
  await waitFor(() => expect(at()).toBe("/settings"));
});
