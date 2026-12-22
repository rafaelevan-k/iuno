"use client";

import type { PortfolioInstrument, PortfolioSummary, PortfolioTransaction } from "@iuno/contracts";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DateTime, Money, Quantity } from "@/components/data/values";
import { Icon } from "@/components/icons";
import { ContentSkeleton } from "@/components/states/page-skeleton";
import { EmptyState, ErrorState } from "@/components/states/page-states";
import { IunoApiError } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { formatDate, formatMoney, fromJakartaInput, toJakartaInput } from "@/lib/format";
import { useInstruments } from "@/lib/queries/instruments";
import { usePortfolioSummary, usePortfolioTransactions, useSaveTransaction, useVoidTransaction } from "@/lib/queries/portfolio";
import styles from "./portfolio.module.css";

const TYPE_LABELS = {
  buy: "Beli saham/obligasi",
  sell: "Jual saham/obligasi",
  subscription: "Subscription reksa dana",
  redemption: "Redemption reksa dana",
  dividend: "Dividen",
  coupon: "Kupon",
  fee: "Biaya",
  tax: "Pajak",
  cash_deposit: "Setoran kas",
  cash_withdrawal: "Penarikan kas",
} as const;

type TransactionType = keyof typeof TYPE_LABELS;
type Notice = { id: number; kind: "success" | "error"; title: string; message: string };
type FormState = {
  type: TransactionType;
  instrumentId: string;
  instrumentMode: "existing" | "manual";
  instrumentName: string;
  instrumentSymbol: string;
  assetClass: "money_market_fund" | "bond_fund" | "equity_fund" | "government_bond" | "corporate_bond" | "equity";
  quantity: string;
  unitPrice: string;
  grossAmount: string;
  feeAmount: string;
  taxAmount: string;
  occurredAt: string;
  notes: string;
};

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

function assetClassLabel(value: string) {
  return ({
    cash: "Kas",
    money_market_fund: "Pasar uang",
    bond_fund: "Reksa dana obligasi",
    equity_fund: "Reksa dana saham",
    government_bond: "Obligasi pemerintah",
    corporate_bond: "Obligasi korporasi",
    equity: "Saham",
  } as Record<string, string>)[value] ?? value;
}

/** The API does not judge the age of a price yet, so a valid one gets its date, not "terkini". */
function priceNote({ priceQuality, priceAsOf }: PortfolioSummary["holdings"][number]) {
  if (priceQuality === "unavailable") return "Harga memakai transaksi terakhir";
  const warning = { valid: "", warning: " · perlu dicek", stale: " · kedaluwarsa" }[priceQuality];
  return `Harga ${formatDate(priceAsOf) ?? "tanpa tanggal"}${warning}`;
}

function TransactionDialog({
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
  onError: (message: string) => void;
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

  useEffect(() => { dialogRef.current?.showModal(); }, []);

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
      onError(message);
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
              <label className={styles.fullField}>Kelas aset<select value={form.assetClass} onChange={(event) => update("assetClass", event.target.value as FormState["assetClass"])}><option value="money_market_fund">Pasar uang</option><option value="bond_fund">Reksa dana obligasi</option><option value="equity_fund">Reksa dana saham</option><option value="government_bond">Obligasi pemerintah</option><option value="corporate_bond">Obligasi korporasi</option><option value="equity">Saham</option></select></label>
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

function VoidDialog({
  target,
  onClose,
  onVoided,
  onError,
}: {
  target: PortfolioTransaction;
  onClose: () => void;
  onVoided: () => void;
  onError: (error: unknown) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const voidEntry = useVoidTransaction();
  const voiding = voidEntry.isPending;
  useEffect(() => { dialogRef.current?.showModal(); }, []);

  return (
    <dialog ref={dialogRef} className={`${styles.dialog} ${styles.confirmDialog}`} onCancel={(event) => { event.preventDefault(); if (!voiding) onClose(); }}>
      <div><span>Konfirmasi pembatalan</span><h2>Batalkan transaksi ini?</h2><p>{TYPE_LABELS[target.type]} senilai <Money value={target.grossAmount} /> akan dikeluarkan dari perhitungan. Riwayatnya tetap disimpan.</p><footer><button type="button" className={styles.ghostButton} onClick={onClose} disabled={voiding}>Kembali</button><button type="button" className={styles.dangerButton} onClick={() => voidEntry.mutate({ entry: target, idempotencyKey }, { onSuccess: onVoided, onError })} disabled={voiding}>{voiding ? "Membatalkan…" : "Ya, batalkan"}</button></footer></div>
    </dialog>
  );
}

export default function Portfolio() {
  const summaryQuery = usePortfolioSummary();
  const transactionsQuery = usePortfolioTransactions();
  const instrumentsQuery = useInstruments();
  const queries = [summaryQuery, transactionsQuery, instrumentsQuery];
  const failed = queries.filter((query) => query.isError);
  const loading = queries.some((query) => query.isFetching);
  const summary = summaryQuery.data;
  const transactions = transactionsQuery.data;
  const [opened, setDialog] = useState<{ editing: PortfolioTransaction | null; type: TransactionType } | null>(null);
  // Links from other pages open the dialog with `?add=`.
  const requested = ["transaction", "contribution"].includes(useSearchParams().get("add") ?? "");
  const dialog = opened ?? (requested ? { editing: null, type: "cash_deposit" as const } : null);
  const [voidTarget, setVoidTarget] = useState<PortfolioTransaction | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeSequence = useRef(0);

  function notify(kind: Notice["kind"], title: string, message: string) {
    noticeSequence.current += 1;
    setNotice({ id: noticeSequence.current, kind, title, message });
  }

  useEffect(() => {
    if (notice?.kind !== "success") return;
    const timeout = window.setTimeout(() => setNotice((current) => current?.id === notice.id ? null : current), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const loaded = summary !== undefined && transactions !== undefined;
  useEffect(() => {
    // The browser looked for `#instrument-…` before the list was there.
    if (loaded && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "center" });
  }, [loaded]);

  function closeDialog() {
    setDialog(null);
    if (!requested) return;
    // Next.js follows this. Without it, reloading would open the dialog again.
    const url = new URL(window.location.href);
    url.searchParams.delete("add");
    window.history.replaceState(null, "", url);
  }

  function afterVoided() {
    setVoidTarget(null);
    notify("success", "Transaksi dibatalkan", "Entri tidak dihapus permanen; riwayat audit tetap tersedia.");
  }

  function voidFailed(error: unknown) {
    notify("error", "Pembatalan gagal", describeApiError(error));
    // This version is gone, so confirming again cannot work.
    if (error instanceof IunoApiError && (error.status === 412 || error.status === 404)) setVoidTarget(null);
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}><div><span className={styles.eyebrow}><Icon name="portfolio" />Portfolio core · ledger nyata</span><h1>Portofolio</h1><p>Kepemilikan, kas, biaya, dan hasil dihitung dari transaksi yang dapat ditelusuri—tanpa eksekusi otomatis.</p></div><button type="button" onClick={() => setDialog({ editing: null, type: "cash_deposit" })}><Icon name="plus" />Catat transaksi</button></header>
      {failed[0] && <ErrorState title={summary && transactions ? "Data terbaru belum dapat dimuat" : "Data portofolio belum dapat dimuat"} description={describeApiError(failed[0].error)} retrying={loading} onRetry={() => failed.forEach((query) => void query.refetch())} />}
      {summary === undefined || transactions === undefined ? failed.length === 0 && <ContentSkeleton shape="list" /> : <>
      <section className={styles.stats} aria-busy={loading}>
        <article><span>Nilai portofolio</span><strong><Money value={summary.totalValue} /></strong><small>Per <DateTime value={summary.asOf} /></small></article>
        <article><span>Unrealized P/L</span><strong><Money signed value={summary.unrealizedPnl} /></strong><small>Harga terakhir atau harga transaksi</small></article>
        <article><span>Kas tercatat</span><strong><Money value={summary.cashBalance} /></strong><small>{summary.transactionCount} transaksi aktif</small></article>
      </section>
      <div className={styles.contentGrid}>
        <main>
          <section className={styles.sectionBlock}><div className={styles.sectionHead}><div><span>Snapshot</span><h2>Kepemilikan aktif</h2></div><small>{summary.holdings.length} instrumen</small></div>
            <div className={styles.holdings}>{summary.holdings.length ? summary.holdings.map((holding) => <article key={holding.instrument.id} id={`instrument-${holding.instrument.id}`}><span className={styles.assetMark}>{holding.instrument.symbol?.slice(0, 2) ?? "IU"}</span><div><h3>{holding.instrument.name}</h3><p>{assetClassLabel(holding.instrument.assetClass)} · <Quantity value={holding.quantity} /></p><small>{priceNote(holding)}</small></div><div className={styles.holdingValue}><strong><Money value={holding.currentValue} /></strong><span><Money signed value={holding.unrealizedPnl} /></span></div></article>) : <EmptyState title="Belum ada kepemilikan" description="Catat pembelian atau subscription pertama. Setoran kas tetap muncul di ringkasan kas." />}</div>
          </section>
          <section className={styles.sectionBlock}><div className={styles.sectionHead}><div><span>Audit trail</span><h2>Transaksi terbaru</h2></div><small>{transactions.length} entri</small></div>
            <div className={styles.transactions}>{transactions.length ? transactions.map((transaction) => <article key={transaction.id}><div className={styles.transactionMain}><span className={styles.typeBadge}>{TYPE_LABELS[transaction.type]}</span><h3>{transaction.instrument?.name ?? TYPE_LABELS[transaction.type]}</h3><p><DateTime value={transaction.occurredAt} />{transaction.notes ? ` · ${transaction.notes}` : ""}</p></div><div className={styles.transactionAmount}><strong><Money value={transaction.grossAmount} /></strong><small>Kas {formatMoney(transaction.cashAmount, { signed: true })}</small></div><div className={styles.rowActions}><button type="button" onClick={() => setDialog({ editing: transaction, type: transaction.type })}>Koreksi</button><button type="button" className={styles.dangerAction} onClick={() => setVoidTarget(transaction)}>Batalkan</button></div></article>) : <EmptyState icon="journal" title="Ledger masih kosong" description="Mulai dari setoran kas atau transaksi investasi yang sudah benar-benar terjadi." />}</div>
          </section>
        </main>
        <aside><Icon name="shield" /><span>Prinsip ledger</span><h2>Koreksi tanpa menghapus jejak.</h2><p>Edit tercatat sebagai perubahan audit. Pembatalan menandai entri tidak aktif, sehingga angka ringkasan pulih tanpa menghilangkan histori.</p><dl><div><dt>Modal tercatat</dt><dd><Money value={summary.investedAmount} /></dd></div><div><dt>Realized P/L</dt><dd><Money signed value={summary.realizedPnl} /></dd></div></dl></aside>
      </div>
      </>}
      {dialog && <TransactionDialog editing={dialog.editing} instruments={instrumentsQuery.data} initialType={dialog.type} onClose={closeDialog} onSaved={(message) => { closeDialog(); notify("success", "Perubahan tersimpan", message); }} onError={(message) => notify("error", "Penyimpanan gagal", message)} />}
      {voidTarget && <VoidDialog target={voidTarget} onClose={() => setVoidTarget(null)} onVoided={afterVoided} onError={voidFailed} />}
      {notice && <div className={`${styles.toast} ${styles[notice.kind]}`} role={notice.kind === "error" ? "alert" : "status"} aria-live={notice.kind === "error" ? "assertive" : "polite"}><span>{notice.kind === "success" ? "✓" : "!"}</span><div><strong>{notice.title}</strong><p>{notice.message}</p></div><button type="button" aria-label="Tutup notifikasi" onClick={() => setNotice(null)}>×</button></div>}
    </div>
  );
}
