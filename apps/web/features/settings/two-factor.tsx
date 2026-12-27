import { useId, useMemo, useState } from "react";
import { encode } from "uqr";
import { OnlineButton } from "@/components/online-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { describeAuthError } from "@/lib/auth/errors";
import { useCreateBackupCodes, usePrepareTwoFactor, useTurnOffTwoFactor, useTurnOnTwoFactor } from "@/lib/queries/security";
import { PasswordInput } from "./password-input";
import { Section } from "./section";

type Open = "on" | "off" | "codes";

/** A code from an app on the user's phone, asked after the password. */
export function TwoFactor({ isOn, hasPassword }: { isOn: boolean; hasPassword: boolean }) {
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  return (
    <Section title="Verifikasi dua langkah" about={hasPassword ? "Setelah password, Iuno meminta kode dari aplikasi autentikator di HP-mu. Masuk dengan passkey tidak memerlukannya." : "Hanya berlaku saat masuk dengan password. Untuk akun Google, atur verifikasi dua langkahnya di akun Google-mu."}>
      {hasPassword && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-card p-5 shadow-lit sm:px-7">
          <p className="m-0 flex items-center gap-3 text-sm">{isOn ? <Badge variant="positive">Menyala</Badge> : <Badge variant="neutral">Mati</Badge>}</p>
          <div className="flex flex-wrap gap-2">
            {isOn
              ? <><OnlineButton variant="secondary" onClick={() => setOpen("codes")}>Buat kode cadangan baru</OnlineButton><OnlineButton variant="ghost" onClick={() => setOpen("off")}>Matikan</OnlineButton></>
              : <OnlineButton variant="secondary" onClick={() => setOpen("on")}>Nyalakan</OnlineButton>}
          </div>
        </div>
      )}
      <Dialog open={open !== null} onOpenChange={(isOpen) => { if (!isOpen) close(); }}>
        {open !== null && <DialogContent className="w-[min(520px,calc(100vw-28px))]">{open === "on" ? <TurnOn onDone={close} /> : open === "off" ? <TurnOff onDone={close} /> : <NewBackupCodes onDone={close} />}</DialogContent>}
      </Dialog>
    </Section>
  );
}

/** First the password, then the app, and the backup codes once it works. */
function TurnOn({ onDone }: { onDone: () => void }) {
  const prepare = usePrepareTwoFactor();
  const turnOn = useTurnOnTwoFactor();
  const id = useId();
  const [code, setCode] = useState("");
  const [isIncomplete, setIsIncomplete] = useState(false);

  if (prepare.data === undefined) return <PasswordStep title="Nyalakan verifikasi dua langkah" about="Siapkan aplikasi autentikator di HP-mu, misalnya Google Authenticator, Microsoft Authenticator, atau 1Password." label="Lanjutkan" work={prepare} />;
  if (turnOn.isSuccess) return <BackupCodes title="Verifikasi dua langkah menyala" codes={prepare.data.backupCodes} onDone={onDone} />;

  const { uri } = prepare.data;
  function submit(event: React.FormEvent) {
    event.preventDefault();
    const digits = code.replace(/\s/g, "");
    setIsIncomplete(!/^\d{6}$/.test(digits));
    if (!/^\d{6}$/.test(digits)) document.getElementById(id)?.focus();
    else if (!turnOn.isPending) turnOn.mutate(digits, { onError: () => document.getElementById(id)?.focus() });
  }

  return (
    <form noValidate className="grid gap-5" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>Hubungkan aplikasinya</DialogTitle>
        <DialogDescription>Pindai kode ini dari aplikasi autentikator, lalu ketik 6 digit yang muncul di sana.</DialogDescription>
      </DialogHeader>
      <div className="grid justify-items-center gap-4">
        <QrCode text={uri} label="Kode QR untuk aplikasi autentikator" />
        <a href={uri} className="inline-flex min-h-touch items-center text-sm text-iuno-blue-soft underline-offset-4 hover:underline">Buka aplikasi autentikator di perangkat ini</a>
      </div>
      <p className="m-0 text-sm leading-relaxed text-muted-foreground">Tidak bisa memindai? Ketik kunci ini di aplikasinya:<br /><code className="text-foreground wrap-anywhere">{(new URL(uri).searchParams.get("secret") ?? "").match(/.{1,4}/g)?.join(" ")}</code></p>
      <Field id={id} label="Kode 6 digit" error={isIncomplete ? "Isi 6 digit dari aplikasinya." : turnOn.error !== null ? describeAuthError(turnOn.error) : undefined}>
        {(control) => <Input {...control} inputMode="numeric" autoComplete="one-time-code" className="tabular-nums" readOnly={turnOn.isPending} value={code} onChange={(event) => setCode(event.target.value)} />}
      </Field>
      <DialogFooter>
        <DialogClose asChild><Button variant="ghost">Batal</Button></DialogClose>
        <OnlineButton type="submit" aria-disabled={turnOn.isPending}>{turnOn.isPending ? "Memeriksa…" : "Nyalakan"}</OnlineButton>
      </DialogFooter>
    </form>
  );
}

function TurnOff({ onDone }: { onDone: () => void }) {
  const turnOff = useTurnOffTwoFactor();
  return <PasswordStep title="Matikan verifikasi dua langkah?" about="Setelah ini, password saja cukup untuk masuk. Kode cadanganmu juga tidak berlaku lagi." label="Matikan" isDestructive work={turnOff} onSuccess={() => { toast.success("Verifikasi dua langkah dimatikan"); onDone(); }} />;
}

function NewBackupCodes({ onDone }: { onDone: () => void }) {
  const create = useCreateBackupCodes();
  return create.data === undefined
    ? <PasswordStep title="Buat kode cadangan baru" about="Kode cadangan yang lama langsung tidak berlaku." label="Buat kode" work={create} />
    : <BackupCodes title="Kode cadangan baru" codes={create.data} onDone={onDone} />;
}

type PasswordStepProps<Data> = {
  title: string;
  about: string;
  label: string;
  isDestructive?: boolean;
  work: { mutate: (password: string, options: { onSuccess: (data: Data) => void; onError: () => void }) => void; isPending: boolean; error: Error | null };
  onSuccess?: () => void;
};

/** The API asks for the password again before each of these. */
function PasswordStep<Data>({ title, about, label, isDestructive = false, work: { mutate, isPending, error }, onSuccess }: PasswordStepProps<Data>) {
  const id = useId();
  const [password, setPassword] = useState("");
  const [isEmpty, setIsEmpty] = useState(false);
  const focus = () => document.getElementById(id)?.focus();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setIsEmpty(password === "");
    if (password === "") focus();
    else if (!isPending) mutate(password, { onSuccess: () => onSuccess?.(), onError: focus });
  }

  return (
    <form method="post" noValidate className="grid gap-5" onSubmit={submit}>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{about}</DialogDescription></DialogHeader>
      <Field id={id} label="Passwordmu" error={isEmpty ? "Isi passwordmu." : error !== null ? describeAuthError(error) : undefined}>
        {(control) => <PasswordInput {...control} autoComplete="current-password" readOnly={isPending} value={password} onChange={(event) => setPassword(event.target.value)} />}
      </Field>
      <DialogFooter>
        <DialogClose asChild><Button variant="ghost">Batal</Button></DialogClose>
        <OnlineButton type="submit" variant={isDestructive ? "destructive" : "primary"} aria-disabled={isPending}>{isPending ? "Memeriksa…" : label}</OnlineButton>
      </DialogFooter>
    </form>
  );
}

function BackupCodes({ title, codes, onDone }: { title: string; codes: readonly string[]; onDone: () => void }) {
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setMessage("Kode cadangan disalin.");
    } catch {
      setMessage("Belum tersalin. Pilih kodenya lalu salin sendiri.");
    }
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>Simpan kode cadangan ini di tempat aman, misalnya pengelola password. Tiap kode bisa dipakai sekali kalau HP-mu hilang, dan tidak ditampilkan lagi setelah ini.</DialogDescription>
      </DialogHeader>
      <ul aria-label="Kode cadangan" className="m-0 grid list-none gap-x-6 gap-y-2 rounded-md bg-crater p-4 font-mono text-sm 2xs:grid-cols-2">{codes.map((code) => <li key={code}>{code}</li>)}</ul>
      <p role="status" className="m-0 text-sm text-muted-foreground empty:hidden">{message}</p>
      <DialogFooter>
        <Button variant="secondary" onClick={() => void copy()}>Salin semua</Button>
        <Button onClick={onDone}>Sudah kusimpan</Button>
      </DialogFooter>
    </>
  );
}

/** Drawn here, so the secret in it never leaves this page. Dark on light, which every scanner reads. */
function QrCode({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => {
    const { size, data } = encode(text, { border: 3 });
    return { size, path: data.flatMap((row, y) => row.flatMap((isDark, x) => isDark ? [`M${x} ${y}h1v1h-1z`] : [])).join("") };
  }, [text]);
  return <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="size-52 rounded-md bg-moon text-night forced-color-adjust-none"><path fill="currentColor" d={path} /></svg>;
}
