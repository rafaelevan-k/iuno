"use client";

import type { CorporateAction, Instrument } from "@iuno/contracts";
import { OnlineButton } from "@/components/online-button";
import { ErrorState } from "@/components/states/page-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api/errors";
import { formatDate, todayInJakarta } from "@/lib/format";
import { useCancelCorporateAction, useCorporateActions } from "@/lib/queries/corporate-actions";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";
import { cn } from "@/lib/utils";
import { ACTION_LABELS, actionTypesOf, describeRatio, FRACTION_RULES } from "./corporate-action-form-values";

function ActionRow({ action, onCancel }: { action: CorporateAction; onCancel: () => void }) {
  const { type, effectiveDate, fractionRule, source, cancelledAt } = action;
  const cancelled = cancelledAt !== null;
  return (
    <li className={cn("grid gap-1.5 border-t border-border pt-4 text-sm first:border-0 first:pt-0", cancelled && "text-muted-foreground")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <strong className="text-base font-strong">{ACTION_LABELS[type]}</strong>
        {cancelled ? <Badge variant="negative">Dibatalkan</Badge> : effectiveDate > todayInJakarta() && <Badge variant="neutral">Belum berlaku</Badge>}
      </div>
      <p className="m-0">{describeRatio(action)}</p>
      <p className="m-0 text-muted-foreground wrap-anywhere">
        {type === "bond_maturity" ? "Tanggal" : "Efektif"} <time dateTime={effectiveDate}>{formatDate(effectiveDate)}</time>. Sumber: {source}.
        {fractionRule !== null && fractionRule !== "keep" && ` Pecahan ${FRACTION_RULES[fractionRule].toLowerCase()}.`}
      </p>
      {!cancelled && <Button variant="link" className="justify-self-start px-0" aria-label={`Batalkan ${ACTION_LABELS[type].toLowerCase()} ${formatDate(effectiveDate)}`} onClick={onCancel}>Batalkan</Button>}
    </li>
  );
}

const explain = (instrument: Instrument) => {
  const [first] = actionTypesOf(instrument.assetClass);
  if (first === "bond_maturity") return "Catat saat obligasi ini jatuh tempo, supaya nilainya memakai pokok dan bukan harga pasar lama.";
  return first === "unit_distribution" ? "Catat kalau manajer investasi membagikan unit, supaya biaya rata-ratamu tetap benar." : "Catat stock split, reverse split, dan saham bonus, supaya unit dan biaya rata-ratamu tetap benar.";
};

/** What changed the units of an instrument, with a way to add or cancel it. */
export function CorporateActionSection({ instrument, onRecord, onCancel }: { instrument: Instrument; onRecord: () => void; onCancel: (action: CorporateAction) => void }) {
  const { data, error, isFetching, refetch } = useCorporateActions(instrument.id);
  if (!data) {
    return error
      ? <ErrorState as="h3" title="Aksi korporasi belum dapat dimuat" description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />
      : <Skeleton role="status" aria-busy="true" aria-label="Memuat aksi korporasi" className="h-24 rounded-xl" />;
  }
  return (
    <>
      <p className="m-0 text-sm leading-relaxed text-muted-foreground">{explain(instrument)}</p>
      {data.length > 0 && <ul className="m-0 grid list-none gap-4 p-0">{data.map((action) => <ActionRow key={action.id} action={action} onCancel={() => onCancel(action)} />)}</ul>}
      <Button variant="secondary" className="justify-self-start" onClick={onRecord}>{instrument.assetClass === "equity" ? "Catat aksi korporasi" : `Catat ${ACTION_LABELS[actionTypesOf(instrument.assetClass)[0]!].toLowerCase()}`}</Button>
    </>
  );
}

/** Asks before an action stops counting. Belongs in a dialog. */
export function CancelCorporateAction({ action, onDone }: { action: CorporateAction; onDone: () => void }) {
  const { mutate, isPending, error } = useCancelCorporateAction();
  const keyFor = useIdempotencyKey();
  const { id, instrumentId, type, effectiveDate } = action;
  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-12">Batalkan {ACTION_LABELS[type].toLowerCase()} ini?</DialogTitle>
        <DialogDescription>
          {describeRatio(action)}, {formatDate(effectiveDate)}. {type === "bond_maturity" ? "Nilainya kembali memakai harga pasar terakhir." : "Unit dan biaya rata-ratamu kembali seperti sebelum aksi ini dicatat."} Catatannya tetap terlihat di daftar.
        </DialogDescription>
      </DialogHeader>
      {error && <p role="alert" className="m-0 rounded-md bg-negative/10 px-4 py-3 text-sm leading-relaxed">{describeApiError(error)}</p>}
      <DialogFooter>
        <DialogClose asChild><Button variant="ghost" disabled={isPending}>Kembali</Button></DialogClose>
        <OnlineButton variant="destructive" disabled={isPending} onClick={() => mutate({ instrumentId, actionId: id, idempotencyKey: keyFor(id) }, { onSuccess: onDone })}>{isPending ? "Membatalkan…" : "Ya, batalkan"}</OnlineButton>
      </DialogFooter>
    </>
  );
}
