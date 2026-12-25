import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast, Toaster } from "@/components/ui/toast";
import { reportAnswer, reportNoAnswer } from "@/lib/offline/connection";
import { expectNoAxeViolations } from "@/test/axe";
import { OnlineButton } from "./online-button";

beforeEach(reportNoAnswer);
afterEach(() => act(() => { toast.dismiss(); reportAnswer(); }));

it("is an ordinary button while Iuno can be reached", async () => {
  reportAnswer();
  const onClick = vi.fn();
  render(<><OnlineButton onClick={onClick}>Hapus</OnlineButton><OnlineButton disabled>Simpan</OnlineButton></>);
  await userEvent.click(screen.getByRole("button", { name: "Hapus" }));
  expect(onClick).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "Hapus" })).not.toHaveAttribute("aria-disabled");
  expect(screen.getByRole("button", { name: "Simpan" })).toBeDisabled();
});

it("does nothing without a connection, and says why, also to someone who uses the keyboard", async () => {
  const onClick = vi.fn();
  const { container } = render(<><OnlineButton onClick={onClick}>Hapus</OnlineButton><Toaster /></>);
  const button = screen.getByRole("button", { name: "Hapus" });
  expect(button).toHaveAttribute("aria-disabled", "true");
  expect(button).toHaveAccessibleDescription("Butuh koneksi");
  await userEvent.tab();
  expect(button).toHaveFocus();
  await userEvent.keyboard("{Enter}{Enter}");
  expect(await screen.findAllByText(/Coba lagi setelah tersambung/)).toHaveLength(1);
  expect(onClick).not.toHaveBeenCalled();
  await expectNoAxeViolations(container);
  act(reportAnswer);
  await userEvent.click(button);
  expect(onClick).toHaveBeenCalledOnce();
});

it("does not send a form, not even with Enter in a field, and does not open a dialog", async () => {
  const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(
    <>
      <form onSubmit={onSubmit}><input aria-label="Nama" /><OnlineButton type="submit">Simpan</OnlineButton></form>
      <Dialog><DialogTrigger asChild><OnlineButton>Buka</OnlineButton></DialogTrigger><DialogContent aria-describedby={undefined}><DialogTitle>Isi</DialogTitle></DialogContent></Dialog>
    </>,
  );
  await userEvent.type(screen.getByLabelText("Nama"), "Iuno{Enter}");
  await userEvent.click(screen.getByRole("button", { name: "Buka" }));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  act(reportAnswer);
  await userEvent.click(screen.getByRole("button", { name: "Simpan" }));
  await userEvent.click(screen.getByRole("button", { name: "Buka" }));
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(screen.getByRole("dialog", { name: "Isi" })).toBeVisible();
});
