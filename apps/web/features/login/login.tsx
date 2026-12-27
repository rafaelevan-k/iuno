"use client";

import { useEffect, useId, useState } from "react";
import { Brand } from "@/components/brand";
import { RisingMoon } from "@/components/data/moon";
import { NightPanel, PhoneSky, panelText, panelTitle } from "@/components/night-panel";
import { ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { getAccount } from "@/lib/auth/account";
import { createAccount, signInWithGoogle, signInWithPasskey, signInWithPassword, verifyTwoFactor } from "@/lib/auth/client";
import { describeAuthError, describeReturnedError } from "@/lib/auth/errors";
import { leaveFor } from "@/lib/auth/leave";
import { loginPath } from "@/lib/auth/redirect";
import { moonShareAt } from "@/lib/moon-phase";
import { countUnsent } from "@/lib/offline/storage";
import { useSignInOptions } from "@/lib/queries/session";
import { useNow } from "@/lib/use-now";

const MINIMUM_PASSWORD_LENGTH = 12;

type LoginProps = {
  /** Already checked by `safeNext`. */
  next: string;
  expired?: boolean;
  /** The user is about to do something that needs a recent sign-in. */
  again?: boolean;
  returnedError?: string | undefined;
};

export function Login({ next, expired = false, again = false, returnedError }: LoginProps) {
  const now = useNow();
  const options = useSignInOptions();
  const [twoFactor, setTwoFactor] = useState(false);
  const [pending, setPending] = useState(false);
  const [unsent, setUnsent] = useState(0);
  const [error, setError] = useState(returnedError === undefined ? null : describeReturnedError(returnedError));

  useEffect(() => {
    // After a refused request, trusting the session again could send the user back and forth forever.
    if (expired) {
      void countUnsent().then(setUnsent);
      return;
    }
    getAccount().then((account) => { if (account !== null) leaveFor(next); }, () => undefined);
  }, [expired, next]);

  /** `work` resolves to false when signing in needs another step. */
  async function run(work: () => Promise<boolean>) {
    setPending(true);
    setError(null);
    try {
      if (await work()) {
        leaveFor(next);
        return; // Keeps the form locked while the next page loads.
      }
    } catch (failure) {
      setError(describeAuthError(failure));
      // The account may have been created on another device in the meantime.
      void options.refetch();
    }
    setPending(false);
  }

  const tonight = now === null ? 0 : moonShareAt(now);
  const creating = options.data?.registrationOpen === true;
  const heading = twoFactor ? "Masukkan kode verifikasi" : creating ? "Buat akunmu" : "Masuk ke Iuno";

  return (
    <main className="relative isolate grid min-h-dvh overflow-x-clip bg-background text-foreground lg:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.2fr)]">
      {/* The moon as it stands tonight. */}
      <NightPanel share={tonight}>
        <Brand href="/" label="Iuno, halaman depan" />
        <>
          <p className={panelTitle}>Ruang untuk berpikir jernih.</p>
          <p className={panelText}>Data keuanganmu hanya terbuka untuk akunmu. Iuno tidak pernah bertransaksi sendiri.</p>
        </>
      </NightPanel>

      <PhoneSky />
      <div className="grid content-center justify-items-center gap-8 px-[max(24px,var(--notch))] pt-[calc(40px+env(safe-area-inset-top))] pb-10">
        <div className="flex w-full max-w-[400px] items-end justify-between gap-4 lg:hidden"><Brand href="/" label="Iuno, halaman depan" /><RisingMoon share={tonight} className="m-1 size-24" /></div>
        <section className="grid w-full max-w-[400px] gap-6" aria-labelledby="login-heading">
          <div className="grid gap-2">
            <h1 id="login-heading" className="m-0 text-[clamp(1.75rem,1.5rem+1vw,2.25rem)] leading-tight font-semibold tracking-hero">{heading}</h1>
            {creating && !twoFactor && <p className="m-0 text-sm leading-relaxed text-muted-foreground">Pakai email yang diatur sebagai pemilik Iuno. Akun hanya bisa dibuat sekali.</p>}
          </div>
          {expired && !twoFactor && error === null && <p role="status" className="m-0 rounded-md bg-warning/10 px-4 py-3 text-sm leading-relaxed">Sesimu sudah berakhir. Masuk lagi untuk melanjutkan.{unsent > 0 && ` ${unsent} perubahan yang belum terkirim masih aman di perangkat ini, dan dikirim setelah kamu masuk.`}</p>}
          {again && !expired && !twoFactor && error === null && <p role="status" className="m-0 rounded-md bg-iuno-blue/10 px-4 py-3 text-sm leading-relaxed">Demi keamanan, masuk lagi dulu. Setelah itu kamu kembali ke halaman tadi.</p>}
          {error !== null && <p role="alert" className="m-0 rounded-md bg-negative/10 px-4 py-3 text-sm leading-relaxed">{error}</p>}

          {options.isPending && <LoginSkeleton />}
          {options.isError && !options.data && (
            <ErrorState title="Belum bisa masuk" description={describeOptionsError(options.error)} onRetry={() => void options.refetch()} retrying={options.isFetching} />
          )}
          {options.data && (twoFactor
            ? <TwoFactorForm pending={pending} onSubmit={(input) => run(async () => { await verifyTwoFactor(input); return true; })} onCancel={() => { setTwoFactor(false); setError(null); }} />
            : (
              <>
                {options.data.passkey && <Button variant="secondary" size="lg" disabled={pending} onClick={() => run(async () => { await signInWithPasskey(); return true; })}>Masuk dengan passkey</Button>}
                {options.data.google && <Button variant="secondary" size="lg" disabled={pending} onClick={() => run(async () => { await signInWithGoogle(next, loginPath(next)); return false; })}>{creating ? "Buat akun dengan Google" : "Masuk dengan Google"}</Button>}
                {(options.data.passkey || options.data.google) && <p className="m-0 text-center text-sm text-muted-foreground">atau dengan password</p>}
                <PasswordForm
                  key={creating ? "create" : "sign-in"}
                  creating={creating}
                  pending={pending}
                  onSubmit={({ name, email, password }) => run(async () => {
                    if (creating) { await createAccount({ name, email, password }); return true; }
                    const needsCode = await signInWithPassword({ email, password });
                    setTwoFactor(needsCode);
                    return !needsCode;
                  })}
                />
              </>
            ))}
        </section>
      </div>
    </main>
  );
}

/** The API is running but has no owner yet: only this page can say what to do. What passes by itself says when to ask again. */
function describeOptionsError(error: Error) {
  return error instanceof IunoApiError && error.code === "SERVICE_UNAVAILABLE" && error.problem && error.retryAfter === undefined
    ? "Login belum diatur di server. Isi IUNO_OWNER_EMAIL dan BETTER_AUTH_SECRET di berkas .env, lalu nyalakan ulang API."
    : describeApiError(error);
}

function LoginSkeleton() {
  return (
    <div role="status" aria-label="Memuat" className="grid gap-4">
      <Skeleton className="h-16" /><Skeleton className="h-16" /><Skeleton className="h-13" />
    </div>
  );
}

function Field({ label, hint, ...props }: React.ComponentProps<typeof Input> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm font-strong">{label}</label>
      <Input id={id} aria-describedby={hint ? `${id}-hint` : undefined} required {...props} />
      {hint && <p id={`${id}-hint`} className="m-0 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function PasswordForm({ creating, pending, onSubmit }: { creating: boolean; pending: boolean; onSubmit: (input: { name: string; email: string; password: string }) => void }) {
  const [visible, setVisible] = useState(false);
  return (
    // `post` keeps the password out of the address if this is sent before the page is ready.
    <form method="post" className="grid gap-5" onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const read = (name: string) => String(data.get(name) ?? "");
      onSubmit({ name: read("name").trim(), email: read("email").trim(), password: read("password") });
    }}>
      {creating && <Field label="Nama" name="name" autoComplete="name" />}
      <Field label="Email" name="email" type="email" autoComplete={creating ? "email" : "username webauthn"} />
      <div className="grid gap-2">
        <Field
          label="Password"
          name="password"
          type={visible ? "text" : "password"}
          autoComplete={creating ? "new-password" : "current-password"}
          autoCapitalize="none"
          spellCheck={false}
          {...(creating ? { minLength: MINIMUM_PASSWORD_LENGTH, hint: `Minimal ${MINIMUM_PASSWORD_LENGTH} karakter. Kalimat panjang lebih mudah diingat.` } : {})}
        />
        <Button variant="link" className="justify-self-start px-0" onClick={() => setVisible((shown) => !shown)}>{visible ? "Sembunyikan password" : "Tampilkan password"}</Button>
      </div>
      <Button type="submit" size="lg" disabled={pending}>{pending ? "Memproses…" : creating ? "Buat akun" : "Masuk"}</Button>
      {!creating && (
        <details className="text-sm text-muted-foreground">
          <summary className="min-h-touch cursor-pointer content-center">Lupa password?</summary>
          <p className="m-0 leading-relaxed">Iuno tidak mengirim email. Di komputer tempat API berjalan, buka terminal di folder proyek lalu jalankan <code className="text-foreground">pnpm auth:reset-password</code>.</p>
        </details>
      )}
    </form>
  );
}

function TwoFactorForm({ pending, onSubmit, onCancel }: { pending: boolean; onSubmit: (input: { code: string; trustDevice: boolean; backup: boolean }) => void; onCancel: () => void }) {
  const [backup, setBackup] = useState(false);
  const [trustDevice, setTrustDevice] = useState(false);
  const trustId = useId();
  return (
    <form method="post" className="grid gap-5" onSubmit={(event) => {
      event.preventDefault();
      const code = String(new FormData(event.currentTarget).get("code") ?? "").trim();
      onSubmit({ code: backup ? code : code.replace(/\s/g, ""), trustDevice, backup });
    }}>
      {/* The key starts an empty field when the kind of code changes. */}
      {backup
        ? <Field key="backup" label="Kode cadangan" name="code" autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus />
        : <Field key="totp" label="Kode 6 digit dari aplikasi autentikator" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\s*(\d\s*){6}" title="6 digit angka" autoFocus />}
      <div className="flex items-center gap-3">
        <Checkbox id={trustId} checked={trustDevice} onCheckedChange={(checked) => setTrustDevice(checked === true)} />
        <label htmlFor={trustId} className="text-sm">Percayai perangkat ini selama 30 hari</label>
      </div>
      <Button type="submit" size="lg" disabled={pending}>{pending ? "Memeriksa…" : "Verifikasi"}</Button>
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="link" className="px-0" onClick={() => setBackup((used) => !used)}>{backup ? "Pakai kode dari aplikasi" : "Pakai kode cadangan"}</Button>
        <Button variant="link" className="px-0" onClick={onCancel}>Kembali</Button>
      </div>
    </form>
  );
}
