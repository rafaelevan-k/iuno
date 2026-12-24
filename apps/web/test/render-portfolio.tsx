import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { expect } from "vitest";
import { AddTransaction } from "@/components/app-shell/add-transaction";
import { Toaster } from "@/components/ui/toast";
import Portfolio from "@/features/portfolio/portfolio";
import { renderPage } from "./render";

/** The page with its toasts and the button of the app frame, once everything has loaded. */
export async function renderPortfolio() {
  const user = userEvent.setup();
  const view = renderPage(<><AddTransaction>Catat transaksi</AddTransaction><Portfolio /><Toaster /></>);
  await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
  return { user, ...view };
}

export const dialog = () => within(screen.getByRole("dialog"));

export async function openNewTransaction(user: UserEvent) {
  await user.click(screen.getByRole("link", { name: "Catat transaksi" }));
  await screen.findByRole("dialog");
  return dialog();
}

/** Picks from one of the styled lists, which open outside the dialog. */
export async function choose(user: UserEvent, label: string | RegExp, option: string | RegExp) {
  await user.click(screen.getByRole("combobox", { name: label }));
  await user.click(await screen.findByRole("option", { name: option }));
}

/** Opens the panel of the transaction with this note. */
export async function openDetails(user: UserEvent, note: string) {
  const row = screen.getByText(note).closest("tr");
  if (row === null) throw new Error(`No row with the note ${note}`);
  await user.click(within(row).getByRole("button"));
  return dialog();
}
