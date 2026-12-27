"use client";

import { useRef, useState } from "react";
import { DateTime } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/states/page-states";
import { UnsentDialog } from "@/components/unsent-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import type { ActiveSession } from "@/lib/auth/client";
import { describeAuthError, needsSignIn } from "@/lib/auth/errors";
import { useSignOut } from "@/lib/auth/use-sign-out";
import { describeDevice } from "@/lib/device-name";
import { formatDate } from "@/lib/format";
import { useIsLoading } from "@/lib/queries/use-is-loading";
import { useChangePassword, useEndOtherSessions, useEndSession, usePasskeys, useSessions, useSignInMethods } from "@/lib/queries/security";
import { useAccount } from "@/lib/queries/session";
import { SECURITY_PAGE, SETTINGS_PAGE } from "@/lib/settings-address";
import { useUnsavedChanges } from "@/lib/unsaved-changes";
import { Passkeys } from "./passkeys";
import { PasswordInput } from "./password-input";
import { Section } from "./section";
import { SignInAgain } from "./sign-in-again";
import { TwoFactor } from "./two-factor";

const MINIMUM_PASSWORD_LENGTH = 12;
const LIST = "m-0 grid list-none gap-0 rounded-xl bg-card px-5 py-1 shadow-lit sm:px-7";
const COMMAND = "rounded-sm bg-crater px-1.5 py-0.5 text-foreground";

/** Who can get into this account, and from where. */
export function SecurityPage() {
  const account = useAccount();
  const methods = useSignInMethods();
  const isLoading = useIsLoading(account, methods, usePasskeys(), useSessions());
  const failed = [account, methods].filter(({ error, data }) => error !== null && data === undefined);
  const hasPassword = methods.data?.includes("credential");
  return (
    <div className="grid gap-10">
      <PageHeader back={{ href: SETTINGS_PAGE, label: "Pengaturan" }} title="Keamanan" about="Cara masuk ke akunmu, dan perangkat yang sedang memakainya." />
      <div className="grid max-w-[760px] gap-12">
        {failed[0]
          ? <ErrorState title="Pengaturan keamanan belum dapat dimuat" description={describeAuthError(failed[0].error)} retrying={failed.some(({ isFetching }) => isFetching)} onRetry={() => failed.forEach(({ refetch }) => void refetch())} />
          : isLoading || account.data === undefined || hasPassword === undefined
            ? <div role="status" aria-busy="true" className="grid gap-12"><span className="sr-only">Memuat pengaturan keamanan…</span><Skeleton className="h-64 rounded-xl" /><Skeleton className="h-32 rounded-xl" /></div>
            : <>
              <Passkeys />
              <Section title="Password" about={hasPassword ? "Tetap berguna sebagai cara masuk cadangan kalau kamu memakai passkey." : <>Akunmu masuk lewat Google, jadi belum punya password. Kalau mau punya, jalankan <code className={COMMAND}>pnpm auth:reset-password</code> di komputer tempat API berjalan.</>}>
                {hasPassword && <PasswordForm email={account.data.email} />}
              </Section>
              <TwoFactor isOn={account.data.twoFactorEnabled === true} hasPassword={hasPassword} />
            </>}
        {!isLoading && <Sessions />}
      </div>
    </div>
  );
}

const EMPTY = { currentPassword: "", newPassword: "", repeated: "" };
type PasswordName = keyof typeof EMPTY;

function PasswordForm({ email }: { email: string }) {
  const change = useChangePassword();
  const [form, setForm] = useState(EMPTY);
  const [endsOthers, setEndsOthers] = useState(true);
  const [errors, setErrors] = useState<Partial<Record<PasswordName, string>>>({});
  const element = useRef<HTMLFormElement>(null);
  useUnsavedChanges(Object.values(form).some((value) => value !== ""));

  function reject(found: Partial<Record<PasswordName, string>>) {
    setErrors(found);
    const [first] = Object.keys(EMPTY).filter((name) => name in found);
    if (first) element.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (change.isPending) return;
    const { currentPassword, newPassword, repeated } = form;
    const found: typeof errors = {
      ...(currentPassword === "" ? { currentPassword: "Isi password yang sekarang." } : {}),
      ...(newPassword.length < MINIMUM_PASSWORD_LENGTH ? { newPassword: `Password minimal ${MINIMUM_PASSWORD_LENGTH} karakter.` } : newPassword === currentPassword ? { newPassword: "Password baru masih sama dengan yang lama." } : {}),
      ...(repeated !== newPassword ? { repeated: "Kedua password baru tidak sama." } : {}),
    };
    reject(found);
    if (Object.keys(found).length > 0) return;
    change.mutate({ currentPassword, newPassword, revokeOtherSessions: endsOthers }, {
      onSuccess: () => { setForm(EMPTY); toast.success("Password diganti", endsOthers ? "Perangkat lain sudah dikeluarkan." : undefined); },
      onError: (error) => { if ("code" in error && error.code === "INVALID_PASSWORD") reject({ currentPassword: describeAuthError(error) }); },
    });
  }
  const isWrongPassword = change.error !== null && "code" in change.error && change.error.code === "INVALID_PASSWORD";
  const bind = (name: PasswordName) => ({ name, value: form[name], readOnly: change.isPending, onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setForm({ ...form, [name]: event.target.value }); setErrors({ ...errors, [name]: undefined }); } });

  return (
    // `post` keeps the passwords out of the address if this is sent before the page is ready.
    <form ref={element} method="post" noValidate className="grid gap-6 rounded-xl bg-card p-5 shadow-lit sm:p-7" onSubmit={submit}>
      {/* A password manager reads from this which password it is. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <Field label="Password sekarang" error={errors.currentPassword}>{(control) => <PasswordInput {...control} {...bind("currentPassword")} autoComplete="current-password" />}</Field>
      <Field label="Password baru" hint={`Minimal ${MINIMUM_PASSWORD_LENGTH} karakter. Kalimat panjang lebih mudah diingat.`} error={errors.newPassword}>{(control) => <PasswordInput {...control} {...bind("newPassword")} autoComplete="new-password" />}</Field>
      <Field label="Ulangi password baru" error={errors.repeated}>{(control) => <PasswordInput {...control} {...bind("repeated")} autoComplete="new-password" />}</Field>
      <label className="flex min-h-touch cursor-pointer items-center gap-3 text-sm"><Checkbox checked={endsOthers} onCheckedChange={(checked) => setEndsOthers(checked === true)} />Keluarkan semua perangkat lain</label>
      {change.error !== null && !isWrongPassword && <p role="alert" className="m-0 rounded-md bg-negative/10 px-4 py-3 text-sm leading-relaxed">{describeAuthError(change.error)}</p>}
      <OnlineButton type="submit" variant="secondary" className="justify-self-start" aria-disabled={change.isPending}>{change.isPending ? "Menyimpan…" : "Ganti password"}</OnlineButton>
    </form>
  );
}

/** Every device that is signed in. Ending the one in use signs out, which also clears this device. */
function Sessions() {
  const { data, error, isFetching, refetch } = useSessions();
  const end = useEndSession();
  const endOthers = useEndOtherSessions();
  const signingOut = useSignOut();
  const [asking, setAsking] = useState<ActiveSession | "others" | null>(null);
  const heading = useRef<HTMLParagraphElement>(null);
  const others = data?.filter(({ isCurrent }) => !isCurrent) ?? [];
  const isEnding = end.isPending || endOthers.isPending;
  const failure = end.error ?? endOthers.error;

  function open(target: ActiveSession | "others") {
    end.reset();
    endOthers.reset();
    setAsking(target);
  }
  function confirm() {
    if (asking === null || isEnding) return;
    const done = (message: string) => () => { setAsking(null); toast.success(message); heading.current?.focus(); };
    if (asking === "others") endOthers.mutate(undefined, { onSuccess: done("Perangkat lain dikeluarkan") });
    else end.mutate(asking.token, { onSuccess: done(`${describeDevice(asking.userAgent)} dikeluarkan`) });
  }

  return (
    <Section title="Perangkat yang sedang masuk" about="Keluarkan yang tidak kamu kenali, lalu ganti passwordmu.">
      {data === undefined
        ? error === null
          ? <Skeleton className="h-32 rounded-xl" />
          : needsSignIn(error)
            ? <SignInAgain next={SECURITY_PAGE}>Kamu masuk lebih dari sehari yang lalu. Untuk melihat dan mengeluarkan perangkat, masuk lagi dulu.</SignInAgain>
            : <div role="alert" className="flex flex-wrap items-center gap-4 text-sm"><p className="m-0">Daftar perangkat belum bisa dimuat. {describeAuthError(error)}</p><Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? "Memuat…" : "Coba lagi"}</Button></div>
        : <div className="grid gap-4">
          <p ref={heading} tabIndex={-1} className="m-0 text-sm text-muted-foreground outline-none">{data.length} perangkat sedang masuk</p>
          <ul className={LIST}>
            {data.map((session) => {
              const { id, userAgent, ipAddress, startedAt, lastUsedAt, isCurrent } = session;
              const name = describeDevice(userAgent);
              return (
                <li key={id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-border py-4 first:border-t-0">
                  <div className="grid min-w-0 flex-[1_1_240px] gap-1 text-sm">
                    <div className="flex flex-wrap items-center gap-2"><h3 className="m-0 text-sm font-strong">{name}</h3>{isCurrent && <Badge variant="positive">Perangkat ini</Badge>}</div>
                    <p className="m-0 leading-relaxed wrap-anywhere text-muted-foreground">Masuk <DateTime value={startedAt} />{!isCurrent && `, terakhir dipakai ${formatDate(lastUsedAt)}`}{ipAddress !== null && `, dari ${ipAddress}`}</p>
                  </div>
                  {isCurrent
                    ? <OnlineButton variant="ghost" disabled={signingOut.leaving} onClick={() => void signingOut.leave()}>{signingOut.leaving ? "Keluar…" : "Keluar"}</OnlineButton>
                    : <OnlineButton variant="ghost" aria-label={`Keluarkan ${name}, masuk ${formatDate(startedAt)}`} onClick={() => open(session)}>Keluarkan</OnlineButton>}
                </li>
              );
            })}
          </ul>
          {signingOut.error !== null && <p role="alert" className="m-0 text-sm text-negative">{signingOut.error}</p>}
          {others.length > 1 && <OnlineButton variant="secondary" className="justify-self-start" onClick={() => open("others")}>Keluarkan semua perangkat lain</OnlineButton>}
        </div>}
      <UnsentDialog signingOut={signingOut} />
      <Dialog open={asking !== null} onOpenChange={(isOpen) => { if (!isOpen && !isEnding) setAsking(null); }}>
        {asking !== null && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{asking === "others" ? `Keluarkan ${others.length} perangkat lain?` : `Keluarkan ${describeDevice(asking.userAgent)}?`}</DialogTitle>
              <DialogDescription>Di sana Iuno akan meminta masuk lagi. Perubahan yang belum terkirim dari sana tetap tersimpan di perangkat itu.</DialogDescription>
            </DialogHeader>
            {failure !== null && (needsSignIn(failure) ? <SignInAgain next={SECURITY_PAGE}>Kamu masuk lebih dari sehari yang lalu.</SignInAgain> : <p role="alert" className="m-0 text-sm text-negative">{describeAuthError(failure)}</p>)}
            <DialogFooter>
              <DialogClose asChild><Button variant="ghost">Batal</Button></DialogClose>
              <OnlineButton variant="destructive" aria-disabled={isEnding} onClick={confirm}>{isEnding ? "Mengeluarkan…" : "Keluarkan"}</OnlineButton>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </Section>
  );
}
