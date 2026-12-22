"use client";

import { AssetClassSchema, type AssetClass, type PortfolioInstrument, type PortfolioTransaction } from "@iuno/contracts";
import { useLayoutEffect, useRef, useState } from "react";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { ASSET_CLASS_LABELS } from "@/lib/asset-classes";
import { fromJakartaInput, toJakartaInput } from "@/lib/format";
import { useSaveTransaction } from "@/lib/queries/portfolio";
import styles from "./portfolio.module.css";
import { TYPE_LABELS, type TransactionType } from "./transaction-types";

type FormState = {
  type: TransactionType;
  instrumentId: string;
  instrumentMode: "existing" | "manual";
  instrumentName: string;
  instrumentSymbol: string;
  assetClass: Exclude<AssetClass, "cash">;
  quantity: string;
  unitPrice: string;
  grossAmount: string;
  feeAmount: string;
  taxAmount: string;
  occurredAt: string;
  notes: string;
};

const INVESTABLE = AssetClassSchema.exclude(["cash"]).options;
const investmentTypes = new Set<TransactionType>(["buy", "sell", "subscription", "redemption", "dividend", "coupon"]);
const quantityTypes = new Set<TransactionType>(["buy", "sell", "subscription", "redemption"]);

function emptyForm(type: TransactionType = "cash_deposit"): FormState {
  return {
    type,
    instrumentId: "",
    instrumentMode: "existing",
    instrumentName: "",
    instrumentSymbol: "",
    assetClass: "money_market_fund",
    quantity: "",
    unitPrice: "",
    grossAmount: "",
    feeAmount: "0",
    taxAmount: "0",
    occurredAt: toJakartaInput(new Date()),
    notes: "",
  };
}

const FIELD_LABELS: Record<string, string> = {
  type: "Jenis transaksi",
  instrumentId: "Instrumen",
  instrument: "Instrumen",
  quantity: "Jumlah unit",
  unitPrice: "Harga per unit",
  grossAmount: "Nominal bruto",
  feeAmount: "Biaya",
  taxAmount: "Pajak",
  occurredAt: "Waktu transaksi",
  notes: "Catatan",
};

/** Names the fields the API rejected, when it said which. */
function describeSaveError(error: unknown) {
  const issues = error instanceof IunoApiError && error.code === "VALIDATION_ERROR" ? error.problem?.errors ?? [] : [];
  // The only rule of this kind: units × price. The API adds the amount it expected.
  const mismatch = issues.find(({ path, code }) => path.at(-1) === "grossAmount" && code === "custom");
  if (mismatch) return `Nominal bruto tidak sesuai dengan jumlah unit × harga per unit. ${mismatch.message}.`;
  const fields = new Set(issues.flatMap(({ path }) => path.map((part) => FIELD_LABELS[part]).find(Boolean) ?? []));
  return fields.size > 0 ? `Periksa isian ini: ${[...fields].join(", ")}.` : describeApiError(error);
}

/** Records one transaction, or corrects `editing`. */
export function TransactionDialog({
  editing,
  instruments,
  initialType,
  onClose,
  onSaved,
  onError,
}: {
  editing: PortfolioTransaction | null;
  /** Undefined until the catalog has loaded. */
  instruments: PortfolioInstrument[] | undefined;
  initialType: TransactionType;
  onClose: () => void;
  onSaved: (message: string) => void;
  /** For a message outside the dialog, which already shows it. */
  onError?: (message: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  // Kept until the form changes, so submitting again cannot record it twice.
  const submissionKey = useRef<string | null>(null);
  const [form, setForm] = useState<FormState>(() => editing === null ? emptyForm(initialType) : {
    ...emptyForm(editing.type),
    type: editing.type,
    instrumentId: editing.instrument?.id ?? "",
    quantity: editing.quantity ?? "",
    unitPrice: editing.unitPrice ?? "",
    grossAmount: editing.grossAmount,
    feeAmount: editing.feeAmount,
    taxAmount: editing.taxAmount,
    occurredAt: toJakartaInput(new Date(editing.occurredAt)),
    notes: editing.notes ?? "",
  });
  const save = useSaveTransaction();
  const saving = save.isPending;
  const [formError, setFormError] = useState<string | null>(null);
  const requiresInstrument = investmentTypes.has(form.type);
  const requiresQuantity = quantityTypes.has(form.type);

  // Closed before it leaves the page: that is when the browser returns the focus to the button that opened it.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  function update<Key extends keyof FormState>(key: Key, value: FormState[Key]) {
    submissionKey.current = null;
    setForm((current) => ({ ...current, [key]: value }));
    setFormError(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requiresInstrument && form.instrumentMode === "existing" && !form.instrumentId) {
      setFormError("Pilih instrumen atau gunakan opsi instrumen manual.");
      return;
    }
    if (requiresInstrument && form.instrumentMode === "manual" && form.instrumentName.trim().length < 2) {
      setFormError("Nama instrumen manual perlu diisi.");
      return;
    }

    const idempotencyKey = submissionKey.current ??= crypto.randomUUID();
    const base = {
      type: form.type,
      currency: "IDR" as const,
      grossAmount: form.grossAmount,
      feeAmount: form.feeAmount || "0",
      taxAmount: form.taxAmount || "0",
      occurredAt: fromJakartaInput(form.occurredAt),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      // A correction replaces the whole entry: without this it would no longer count for its goal.
      ...(editing?.goalId ? { goalId: editing.goalId } : {}),
      ...(requiresQuantity ? { quantity: form.quantity, unitPrice: form.unitPrice } : {}),
      ...(requiresInstrument && form.instrumentMode === "existing" ? { instrumentId: form.instrumentId } : {}),
      ...(requiresInstrument && form.instrumentMode === "manual" ? {
        instrument: {
          externalId: `manual:${(form.instrumentSymbol || form.instrumentName).toLowerCase().replace(/[^a-z0-9]+/g, "-")}:${idempotencyKey}`,
          assetClass: form.assetClass,
          ...(form.instrumentSymbol.trim() ? { symbol: form.instrumentSymbol.trim().toUpperCase() } : {}),
          name: form.instrumentName.trim(),
          issuerOrManager: "Dicatat manual",
        },
      } : {}),
    };

    setFormError(null);
    try {
      await save.mutateAsync({ editing, input: base, idempotencyKey });
      onSaved(editing === null ? "Transaksi ditambahkan ke ledger." : "Koreksi tersimpan dan tetap tercatat di audit trail.");
    } catch (error) {
      const message = describeSaveError(error);
      setFormError(message);
      onError?.(message);
    }
  }

  return (
    <dialog ref={dialogRef} className={styles.dialog} onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
      <form onSubmit={submit}>
        <header>
          <div><span>Ledger portofolio</span><h2>{editing === null ? "Catat transaksi" : "Koreksi transaksi"}</h2></div>
          <button type="button" aria-label="Tutup dialog" onClick={onClose} disabled={saving}>×</button>
        </header>
        <p className={styles.dialogIntro}>Nominal disimpan dalam IDR. Iuno hanya mencatat keputusanmu dan tidak mengeksekusi transaksi.</p>
        {formError && <div className={styles.formError} role="alert"><strong>Belum dapat disimpan</strong><span>{formError}</span></div>}
        <div className={styles.formGrid}>
          <label className={styles.fullField}>Jenis transaksi<select value={form.type} onChange={(event) => update("type", event.target.value as TransactionType)}>{Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          {requiresInstrument && <>
            <label className={styles.fullField}>Sumber instrumen<select value={form.instrumentMode} onChange={(event) => update("instrumentMode", event.target.value as FormState["instrumentMode"])}><option value="existing">Pilih dari katalog</option><option value="manual">Catat instrumen baru</option></select></label>
            {form.instrumentMode === "existing" ? (
              <label className={styles.fullField}>Instrumen<select required value={form.instrumentId} onChange={(event) => update("instrumentId", event.target.value)}><option value="">Pilih instrumen</option>{instruments?.map((instrument) => <option key={instrument.id} value={instrument.id}>{instrument.symbol ? `${instrument.symbol} · ` : ""}{instrument.name}</option>)}</select><small>{instruments === undefined ? "Katalog belum dapat dimuat. Kamu tetap bisa memakai ‘Catat instrumen baru’." : instruments.length === 0 ? "Katalog kosong—pilih ‘Catat instrumen baru’." : "Gunakan instrumen yang sama agar lot dan P/L tetap tersambung."}</small></label>
            ) : <>
              <label>Nama instrumen<input required minLength={2} value={form.instrumentName} onChange={(event) => update("instrumentName", event.target.value)} placeholder="Sucorinvest Money Market Fund" /></label>
              <label>Simbol (opsional)<input value={form.instrumentSymbol} onChange={(event) => update("instrumentSymbol", event.target.value)} placeholder="SMMF" /></label>
              <label className={styles.fullField}>Kelas aset<select value={form.assetClass} onChange={(event) => update("assetClass", event.target.value as FormState["assetClass"])}>{INVESTABLE.map((value) => <option key={value} value={value}>{ASSET_CLASS_LABELS[value]}</option>)}</select></label>
            </>}
          </>}
          {requiresQuantity && <><label>Jumlah unit<input required inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" value={form.quantity} onChange={(event) => update("quantity", event.target.value.replace(",", "."))} placeholder="0.000000" /></label><label>Harga per unit<input required inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,8})?" value={form.unitPrice} onChange={(event) => update("unitPrice", event.target.value.replace(",", "."))} placeholder="1523.4567" /><small>Isi NAB lengkap dengan desimalnya.</small></label></>}
          <label>Nominal bruto<input required inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" value={form.grossAmount} onChange={(event) => update("grossAmount", event.target.value.replace(",", "."))} placeholder="250000" /><small>Sebelum biaya dan pajak.</small></label>
          <label>Waktu transaksi (WIB)<input required type="datetime-local" value={form.occurredAt} onChange={(event) => update("occurredAt", event.target.value)} /></label>
          <label>Biaya<input required inputMode="decimal" value={form.feeAmount} onChange={(event) => update("feeAmount", event.target.value.replace(",", "."))} /></label>
          <label>Pajak<input required inputMode="decimal" value={form.taxAmount} onChange={(event) => update("taxAmount", event.target.value.replace(",", "."))} /></label>
          <label className={styles.fullField}>Catatan (opsional)<textarea maxLength={500} value={form.notes} onChange={(event) => update("notes", event.target.value)} placeholder="Konteks singkat agar mudah ditelusuri nanti." /></label>
        </div>
        <footer><button type="button" className={styles.ghostButton} onClick={onClose} disabled={saving}>Batal</button><button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? "Menyimpan…" : editing === null ? "Simpan transaksi" : "Simpan koreksi"}</button></footer>
      </form>
    </dialog>
  );
}
