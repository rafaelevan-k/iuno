import { useId, useRef, useState } from "react";
import { DateTime } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { AuthError } from "@/lib/auth/account";
import type { Passkey } from "@/lib/auth/client";
import { describeAuthError, needsSignIn } from "@/lib/auth/errors";
import { describeDevice } from "@/lib/device-name";
import { useAddPasskey, usePasskeys, useRemovePasskey, useRenamePasskey } from "@/lib/queries/security";
import { SECURITY_PAGE } from "@/lib/settings-address";
import { Section } from "./section";
import { SignInAgain } from "./sign-in-again";

const LONGEST_NAME = 60;
const nameOf = ({ name }: Passkey) => name ?? "Passkey tanpa nama";
/** The browser says the same for closing its window and for waiting too long. */
const wasCancelled = (error: Error) => error instanceof AuthError && ["AUTH_CANCELLED", "ERROR_CEREMONY_ABORTED", "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY", "UNKNOWN_ERROR"].includes(error.code);

type Open = { action: "add" } | { action: "rename" | "remove"; passkey: Passkey };

/** Only shown once the page runs in a browser, see `SecurityPage`. */
export function Passkeys() {
  const { data, error, isFetching, refetch } = usePasskeys();
  const [open, setOpen] = useState<Open | null>(null);
  const summary = useRef<HTMLParagraphElement>(null);
  const isSupported = typeof window.PublicKeyCredential === "function";
  const close = () => setOpen(null);

  return (
    <Section title="Passkey" about="Masuk dengan sidik jari, wajah, atau PIN perangkatmu. Tidak ada yang perlu diingat, dan tidak bisa dicuri lewat situs palsu.">
      {data === undefined
        ? error === null
          ? <Skeleton className="h-20 rounded-xl" />
          : <div role="alert" className="flex flex-wrap items-center gap-4 text-sm"><p className="m-0">Daftar passkey belum bisa dimuat. {describeAuthError(error)}</p><Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? "Memuat…" : "Coba lagi"}</Button></div>
        : <div className="grid gap-4">
          <p ref={summary} tabIndex={-1} className="m-0 text-sm text-muted-foreground outline-none">{data.length === 0 ? "Belum ada passkey." : `${data.length} passkey terdaftar`}</p>
          {data.length > 0 && (
            <ul className="m-0 grid list-none gap-0 rounded-xl bg-card px-5 py-1 shadow-lit sm:px-7">
              {data.map((passkey) => (
                <li key={passkey.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border py-4 first:border-t-0">
                  <div className="grid min-w-0 flex-[1_1_200px] gap-1 text-sm">
                    <h3 className="m-0 text-sm font-strong wrap-anywhere">{nameOf(passkey)}</h3>
                    {passkey.createdAt !== null && <p className="m-0 text-muted-foreground">Ditambahkan <DateTime value={passkey.createdAt} /></p>}
                  </div>
                  <div className="flex gap-1">
                    <OnlineButton variant="ghost" aria-label={`Ganti nama ${nameOf(passkey)}`} onClick={() => setOpen({ action: "rename", passkey })}>Ganti nama</OnlineButton>
                    <OnlineButton variant="ghost" aria-label={`Hapus ${nameOf(passkey)}`} onClick={() => setOpen({ action: "remove", passkey })}>Hapus</OnlineButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {isSupported
            ? <OnlineButton variant="secondary" className="justify-self-start" onClick={() => setOpen({ action: "add" })}>Tambah passkey</OnlineButton>
            : <p className="m-0 text-sm leading-relaxed text-muted-foreground">Browser ini tidak mendukung passkey. Tambahkan dari browser atau perangkat lain.</p>}
        </div>}
      <Dialog open={open !== null} onOpenChange={(isOpen) => { if (!isOpen) close(); }}>
        {open !== null && (
          <DialogContent>
            {open.action === "remove" ? <RemovePasskey passkey={open.passkey} onRemoved={() => { close(); summary.current?.focus(); }} /> : <NamePasskey passkey={open.action === "rename" ? open.passkey : null} onDone={close} />}
          </DialogContent>
        )}
      </Dialog>
    </Section>
  );
}

/** A new passkey when there is none to rename. */
function NamePasskey({ passkey, onDone }: { passkey: Passkey | null; onDone: () => void }) {
  const id = useId();
  const add = useAddPasskey();
  const rename = useRenamePasskey();
  const [name, setName] = useState(() => passkey === null ? describeDevice(navigator.userAgent) : passkey.name ?? "");
  const [isEmpty, setIsEmpty] = useState(false);
  const error = add.error ?? rename.error;
  const isPending = add.isPending || rename.isPending;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const wanted = name.trim();
    setIsEmpty(wanted === "");
    if (wanted === "") return document.getElementById(id)?.focus();
    if (isPending) return;
    if (passkey === null) add.mutate(wanted, { onSuccess: () => { toast.success("Passkey ditambahkan", "Mulai sekarang kamu bisa memakainya di halaman masuk."); onDone(); } });
    else rename.mutate({ id: passkey.id, name: wanted }, { onSuccess: () => { toast.success("Nama passkey diganti"); onDone(); } });
  }

  return (
    <form noValidate className="grid gap-5" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{passkey === null ? "Tambah passkey" : "Ganti nama passkey"}</DialogTitle>
        <DialogDescription>{passkey === null ? "Setelah ini, browsermu meminta sidik jari, wajah, atau PIN." : "Namanya hanya untukmu, supaya mudah dikenali di daftar."}</DialogDescription>
      </DialogHeader>
      <Field id={id} label="Nama" hint={passkey === null && "Supaya mudah dikenali di daftar, misalnya nama perangkatnya."} error={isEmpty ? "Isi namanya." : undefined}>
        {(control) => <Input {...control} autoComplete="off" maxLength={LONGEST_NAME} readOnly={isPending} value={name} onChange={(event) => setName(event.target.value)} />}
      </Field>
      {error !== null && (needsSignIn(error)
        ? <SignInAgain next={SECURITY_PAGE}>Kamu masuk lebih dari sehari yang lalu. Untuk menambah passkey, masuk lagi dulu.</SignInAgain>
        : <p role="alert" className="m-0 text-sm text-negative">{wasCancelled(error) ? "Passkey belum ditambahkan, karena dibatalkan atau waktunya habis. Coba lagi." : describeAuthError(error)}</p>)}
      <DialogFooter>
        <DialogClose asChild><Button variant="ghost">Batal</Button></DialogClose>
        <OnlineButton type="submit" aria-disabled={isPending}>{passkey === null ? add.isPending ? "Menunggu perangkatmu…" : "Lanjutkan" : rename.isPending ? "Menyimpan…" : "Simpan nama"}</OnlineButton>
      </DialogFooter>
    </form>
  );
}

function RemovePasskey({ passkey, onRemoved }: { passkey: Passkey; onRemoved: () => void }) {
  const remove = useRemovePasskey();
  return (
    <>
      <DialogHeader>
        <DialogTitle>Hapus {nameOf(passkey)}?</DialogTitle>
        <DialogDescription>Passkey ini tidak bisa dipakai masuk lagi. Hapus juga dari pengelola password di perangkatmu, karena Iuno tidak bisa melakukannya.</DialogDescription>
      </DialogHeader>
      {remove.error !== null && <p role="alert" className="m-0 text-sm text-negative">{describeAuthError(remove.error)}</p>}
      <DialogFooter>
        <DialogClose asChild><Button variant="ghost">Batal</Button></DialogClose>
        <OnlineButton variant="destructive" aria-disabled={remove.isPending} onClick={() => { if (!remove.isPending) remove.mutate(passkey.id, { onSuccess: () => { toast.success("Passkey dihapus"); onRemoved(); } }); }}>{remove.isPending ? "Menghapus…" : "Hapus passkey"}</OnlineButton>
      </DialogFooter>
    </>
  );
}
