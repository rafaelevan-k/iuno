"use client";

import type { FinancialBaseline, Goal, ReplaceGoal } from "@iuno/contracts";
import { formatDecimal, parseDecimal } from "@iuno/domain/decimal";
import { MONEY_FRACTION_DIGITS } from "@iuno/domain/portfolio";
import { useIsMutating } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import { Figure } from "@/components/data/figure";
import { Money } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { requestAddress } from "@/features/recommendations/request-address";
import { isUsable } from "@/features/recommendations/request-values";
import { SCENARIOS_PAGE } from "@/features/scenarios/scenario-address";
import { describeApiError } from "@/lib/api/errors";
import { formatDate, formatMoney } from "@/lib/format";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useArchivedGoals, useArchiveGoal, useGoals, useSetGoalStatus } from "@/lib/queries/goals";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { GoalCard } from "./goal-card";
import { GoalForm } from "./goal-form";
import { GoalSimulation } from "./goal-simulation";

/** The open dialog. `from` is the button that gets the focus back. */
type Opened = { kind: "form"; goal: Goal | null; from: string } | { kind: "simulation" | "archive"; goal: Goal; from: string };

const ADD_BUTTON = "add-goal";
const buttonId = (goal: Goal, action: "edit" | "simulate" | "more") => `goal-${goal.id}-${action}`;

const STATUS_CHANGED: Record<ReplaceGoal["status"], string> = { active: "Tujuan aktif lagi", paused: "Tujuan dijeda", completed: "Tujuan ditandai selesai" };

export default function Goals() {
  const { data: goals, error, isFetching, refetch } = useGoals();
  const [opened, setOpened] = useState<Opened | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const setStatus = useSetGoalStatus();
  const keyFor = useIdempotencyKey();
  const saving = useIsMutating() > 0;

  function changeStatus(goal: Goal, status: ReplaceGoal["status"], onChanged?: () => void) {
    if (setStatus.isPending) return;
    setStatus.mutate({ goal, status, idempotencyKey: keyFor([goal.id, goal.version, status]) }, {
      onSuccess: () => { toast.success(STATUS_CHANGED[status], goal.name); onChanged?.(); },
      onError: (failure) => toast.error(`${goal.name} belum diubah`, describeApiError(failure)),
    });
  }

  /** The button may be gone: its goal was archived, or the page is no longer empty. */
  const returnFocus = (from: string) => (document.getElementById(from) ?? heading.current)?.focus();

  return (
    <div className="grid gap-8">
      <header className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-end md:gap-8">
        <div className="grid gap-3">
          <p className="m-0 flex items-center gap-2 font-mono text-xs font-semibold tracking-eyebrow text-iuno-blue-soft uppercase"><Icon name="target" className="size-4" />Rencana</p>
          <h1 ref={heading} tabIndex={-1} className="m-0 font-display text-[clamp(36px,4vw,50px)] leading-tight font-normal tracking-display outline-none">Tujuan finansial</h1>
          <p className="m-0 max-w-[650px] text-sm leading-relaxed text-muted-foreground">Setiap tujuan punya target, tanggal, dan prioritasnya sendiri. Iuno menghitung kontribusinya dan memeriksa apakah alokasinya cocok.</p>
        </div>
        <Button id={ADD_BUTTON} disabled={goals === undefined} onClick={() => setOpened({ kind: "form", goal: null, from: ADD_BUTTON })}><Icon name="plus" />Tambah tujuan</Button>
      </header>

      {error && <ErrorState title={goals ? "Tujuan terbaru belum dapat dimuat" : "Tujuan belum dapat dimuat"} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
      {goals === undefined ? !error && <ContentSkeleton shape="list" /> : <>
        {goals.length === 0
          ? <EmptyState as="h2" icon="target" title="Belum ada tujuan" description="Beri nama untuk uang yang sedang kamu kumpulkan, misalnya dana darurat atau biaya wisuda." action={<Button onClick={() => setOpened({ kind: "form", goal: null, from: ADD_BUTTON })}><Icon name="plus" />Buat tujuan pertama</Button>} className="rounded-xl border border-border" />
          : <>
            <Totals goals={goals.filter(({ status }) => status === "active")} />
            <section aria-labelledby="goal-list" className="grid gap-4">
              <h2 id="goal-list" className="m-0 font-display text-2xl font-normal tracking-title">Daftar tujuan</h2>
              <div className="grid gap-4 xl:grid-cols-2">
                {goals.map((goal) => (
                  <GoalCard
                    key={goal.id}
                    goal={goal}
                    action={<div className="flex shrink-0 gap-1">
                      <Button id={buttonId(goal, "edit")} variant="secondary" aria-label={`Ubah ${goal.name}`} onClick={() => setOpened({ kind: "form", goal, from: buttonId(goal, "edit") })}>Ubah</Button>
                      <Menu modal={false}>
                        <MenuTrigger asChild><IconButton id={buttonId(goal, "more")} icon="more" label={`Tindakan lain untuk ${goal.name}`} /></MenuTrigger>
                        <MenuContent align="end">
                          {goal.status !== "active" && <MenuItem onSelect={() => changeStatus(goal, "active")}>Aktifkan lagi</MenuItem>}
                          {goal.status === "active" && <MenuItem onSelect={() => changeStatus(goal, "paused")}>Jeda</MenuItem>}
                          {goal.status !== "completed" && <MenuItem onSelect={() => changeStatus(goal, "completed")}>Tandai selesai</MenuItem>}
                          <MenuSeparator />
                          <MenuItem onSelect={() => setOpened({ kind: "archive", goal, from: buttonId(goal, "more") })}>Arsipkan…</MenuItem>
                        </MenuContent>
                      </Menu>
                    </div>}
                    footer={<>
                      {isUsable(goal) && <Button asChild variant="secondary"><Link href={requestAddress({ goalId: goal.id })} aria-label={`Minta rekomendasi untuk ${goal.name}`}><Icon name="spark" />Minta rekomendasi</Link></Button>}
                      {goal.status !== "completed" && <Button id={buttonId(goal, "simulate")} variant="outline" aria-label={`Simulasi ${goal.name}`} onClick={() => setOpened({ kind: "simulation", goal, from: buttonId(goal, "simulate") })}><Icon name="trend" />Simulasi</Button>}
                      <Button asChild variant="ghost"><Link href={`/portfolio?goal=${goal.id}#transactions`} aria-label={`Riwayat kontribusi ${goal.name}`}>Riwayat kontribusi<Icon name="arrow" /></Link></Button>
                    </>}
                  />
                ))}
              </div>
              <p className="m-0 max-w-[720px] text-sm leading-relaxed text-muted-foreground">Dana terkumpul dihitung dari transaksi yang ditautkan ke tujuan. Pilih tujuannya saat mencatat, atau koreksi transaksi lama untuk menautkannya. Untuk melihat apakah semuanya tetap tercapai kalau pasar turun atau pemasukanmu hilang, buka <Link href={SCENARIOS_PAGE} className="text-iuno-blue-soft underline underline-offset-4">Simulasi skenario</Link>.</p>
            </section>
          </>}
        <Archive onRestore={(goal, onRestored) => changeStatus(goal, "active", onRestored)} />
      </>}

      <Dialog open={opened !== null} onOpenChange={(open) => { if (!open && !saving) setOpened(null); }}>
        {opened && goals && (
          <DialogContent
            {...(opened.kind === "form" ? { "aria-describedby": undefined } : {})}
            // A click next to the dialog must not throw away what was typed.
            onInteractOutside={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => { event.preventDefault(); returnFocus(opened.from); }}
          >
            {opened.kind === "form" && (
              <GoalForm
                inDialog
                goal={opened.goal}
                defaultPriority={goals.length + 1}
                onSaved={() => { setOpened(null); toast.success("Tujuan tersimpan"); }}
                onReload={async (id) => { const { data, isError } = await refetch(); return isError || data === undefined ? undefined : data.find((goal) => goal.id === id) ?? null; }}
                secondaryAction={<DialogClose asChild><Button variant="ghost">Batal</Button></DialogClose>}
              />
            )}
            {opened.kind === "simulation" && <GoalSimulation goal={opened.goal} />}
            {opened.kind === "archive" && <ArchiveConfirmation goal={opened.goal} onDone={() => setOpened(null)} />}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

const toMinor = (amount: string) => parseDecimal(amount, MONEY_FRACTION_DIGITS);
const fromMinor = (minor: bigint) => formatDecimal(minor, MONEY_FRACTION_DIGITS);
const sum = (amounts: (string | null)[]) => amounts.reduce((total, amount) => total + toMinor(amount ?? "0"), BigInt(0));

const TOTAL_PANEL = "m-0 rounded-xl border border-border bg-panel p-5";

/** The active goals together, next to what is available for them. */
function Totals({ goals }: { goals: Goal[] }) {
  const { data: baseline, isPending, isError } = useFinancialBaseline();
  const funded = sum(goals.map(({ progress }) => progress.fundedAmount));
  // Not the targets minus what is there: what one goal has too much does not help another.
  const missing = sum(goals.map(({ progress }) => progress.remainingAmount));
  const required = sum(goals.map(({ plan }) => plan.requiredMonthlyContribution));
  const overdue = goals.filter(({ plan }) => plan.overdue).length;
  return (
    <section aria-label="Semua tujuan aktif" className="grid gap-3 md:grid-cols-3">
      <dl className={TOTAL_PANEL}><Figure term="Terkumpul" note={describeMissing(goals, missing)} className={TOTAL_VALUE}><Money value={fromMinor(funded)} /></Figure></dl>
      <dl className={TOTAL_PANEL}><Figure term="Kontribusi yang dibutuhkan per bulan" note={overdue > 0 ? `Belum termasuk ${overdue} tujuan yang tanggalnya sudah lewat` : `Untuk ${goals.length} tujuan aktif`} className={TOTAL_VALUE}><Money value={fromMinor(required)} /></Figure></dl>
      {isPending
        ? <Skeleton className="h-28 rounded-xl" />
        : <dl className={TOTAL_PANEL}><Figure term="Budget investasi per bulan" note={isError ? "Belum dapat dimuat" : describeBudget(baseline, required)} className={TOTAL_VALUE}><Money value={baseline?.investableBudget} /></Figure></dl>}
    </section>
  );
}

const TOTAL_VALUE = "text-2xl";

function describeMissing(goals: Goal[], missing: bigint) {
  if (goals.length === 0) return "Tidak ada tujuan yang aktif";
  return missing > BigInt(0) ? `Masih kurang ${formatMoney(fromMinor(missing))} untuk semua target` : "Semua target sudah terkumpul";
}

function describeBudget(baseline: FinancialBaseline | null | undefined, required: bigint) {
  if (!baseline) return "Kondisi keuanganmu belum diisi";
  const left = toMinor(baseline.investableBudget) - required;
  return left < BigInt(0) ? `Kurang ${formatMoney(fromMinor(-left))} dari yang dibutuhkan` : "Cukup untuk semua tujuan aktif";
}

function ArchiveConfirmation({ goal, onDone }: { goal: Goal; onDone: () => void }) {
  const archive = useArchiveGoal();
  const keyFor = useIdempotencyKey();
  return (
    <>
      <DialogHeader>
        <DialogTitle>Arsipkan {goal.name}?</DialogTitle>
        <DialogDescription>Tujuan ini tidak lagi tampil di daftar dan tidak bisa ditautkan ke transaksi baru. Transaksinya tetap tercatat, dan tujuannya bisa dipulihkan dari arsip.</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <DialogClose asChild><Button variant="ghost">Batal</Button></DialogClose>
        <Button
          variant="destructive"
          disabled={archive.isPending}
          onClick={() => archive.mutate({ goal, idempotencyKey: keyFor([goal.id, goal.version]) }, {
            onSuccess: () => toast.success("Tujuan diarsipkan", goal.name),
            onError: (failure) => toast.error(`${goal.name} belum diarsipkan`, describeApiError(failure)),
            // After a failure too: the list behind the dialog has the latest data by now.
            onSettled: onDone,
          })}
        >{archive.isPending ? "Mengarsipkan…" : "Arsipkan"}</Button>
      </DialogFooter>
    </>
  );
}

/** Loaded only when someone asks for it. */
function Archive({ onRestore }: { onRestore: (goal: Goal, onRestored: () => void) => void }) {
  const [open, setOpen] = useState(false);
  const { data, error, isFetching, refetch } = useArchivedGoals({ enabled: open });
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <section aria-label="Arsip tujuan" className="grid justify-items-start gap-4 border-t border-border pt-6">
      <Button ref={toggle} variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="chevron" className={open ? "rotate-90" : undefined} />{open ? "Sembunyikan arsip" : "Tampilkan arsip"}</Button>
      {open && (error
        ? <ErrorState as="h3" title="Arsip belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} className="w-full" />
        : data === undefined
          ? <div role="status" aria-busy="true" className="w-full"><span className="sr-only">Memuat arsip…</span><Skeleton className="h-20 rounded-xl" /></div>
          : data.length === 0
            ? <p className="m-0 text-sm text-muted-foreground">Arsipnya kosong.</p>
            : <ul className="m-0 grid w-full list-none gap-3 p-0">{data.map((goal) => (
              <li key={goal.id} className="flex items-center justify-between gap-4 rounded-xl border border-border bg-panel p-4 sm:p-5">
                <div className="grid min-w-0 gap-1"><strong className="font-strong wrap-anywhere">{goal.name}</strong><span className="text-sm text-muted-foreground"><Money value={goal.targetAmount} /> · diarsipkan {formatDate(goal.archivedAt)}</span></div>
                <Button variant="secondary" aria-label={`Pulihkan ${goal.name}`} onClick={() => onRestore(goal, () => toggle.current?.focus())}>Pulihkan</Button>
              </li>
            ))}</ul>)}
    </section>
  );
}
