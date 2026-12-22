"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import {
  createPortfolioTransaction,
  getPortfolioInstruments,
  getPortfolioSummary,
  getPortfolioTransactions,
  IunoApiError,
  replacePortfolioTransaction,
  voidPortfolioTransaction,
  type PortfolioInstrument,
  type PortfolioSummary,
  type PortfolioTransaction,
} from "@/lib/iuno-api";
import { formatRupiah } from "@/lib/mock-data";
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

function localDateTimeValue(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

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
    occurredAt: localDateTimeValue(),
    notes: "",
  };
}

const amount = (value: string | null | undefined) => formatRupiah(Number(value ?? 0));
/** The entry changed after this page loaded it. */
const isOutdated = (error: unknown) => error instanceof IunoApiError && error.status === 412;
const errorMessage = (error: unknown) => {
  if (isOutdated(error)) return "Transaksi ini sudah diubah dari tempat lain. Daftar sudah diperbarui; buka lagi transaksinya lalu ulangi perubahanmu.";
  return error instanceof IunoApiError ? error.message : "Terjadi kendala tak terduga. Coba lagi.";
};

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

function TransactionDialog({
  editing,
  instruments,
  initialType,
  onClose,
  onSaved,
  onError,
}: {
  editing: PortfolioTransaction | null;
  instruments: PortfolioInstrument[];
  initialType: TransactionType;
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (message: string, outdated: boolean) => void;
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
    occurredAt: localDateTimeValue(new Date(editing.occurredAt)),
    notes: editing.notes ?? "",
  });
  const [saving, setSaving] = useState(false);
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
      occurredAt: new Date(form.occurredAt).toISOString(),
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

    setSaving(true);
    setFormError(null);
    try {
      if (editing === null) {
        await createPortfolioTransaction(base, idempotencyKey);
        onSaved("Transaksi ditambahkan ke ledger dan ringkasan sudah diperbarui.");
      } else {
        await replacePortfolioTransaction(editing, base, idempotencyKey);
        onSaved("Koreksi tersimpan dan tetap tercatat di audit trail.");
      }
    } catch (error) {
      const message = errorMessage(error);
      setFormError(message);
      onError(message, isOutdated(error));
      setSaving(false);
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
              <label className={styles.fullField}>Instrumen<select required value={form.instrumentId} onChange={(event) => update("instrumentId", event.target.value)}><option value="">Pilih instrumen</option>{instruments.map((instrument) => <option key={instrument.id} value={instrument.id}>{instrument.symbol ? `${instrument.symbol} · ` : ""}{instrument.name}</option>)}</select><small>{instruments.length === 0 ? "Katalog kosong—pilih ‘Catat instrumen baru’." : "Gunakan instrumen yang sama agar lot dan P/L tetap tersambung."}</small></label>
            ) : <>
              <label>Nama instrumen<input required minLength={2} value={form.instrumentName} onChange={(event) => update("instrumentName", event.target.value)} placeholder="Sucorinvest Money Market Fund" /></label>
              <label>Simbol (opsional)<input value={form.instrumentSymbol} onChange={(event) => update("instrumentSymbol", event.target.value)} placeholder="SMMF" /></label>
              <label className={styles.fullField}>Kelas aset<select value={form.assetClass} onChange={(event) => update("assetClass", event.target.value as FormState["assetClass"])}><option value="money_market_fund">Pasar uang</option><option value="bond_fund">Reksa dana obligasi</option><option value="equity_fund">Reksa dana saham</option><option value="government_bond">Obligasi pemerintah</option><option value="corporate_bond">Obligasi korporasi</option><option value="equity">Saham</option></select></label>
            </>}
          </>}
          {requiresQuantity && <><label>Jumlah unit<input required inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" value={form.quantity} onChange={(event) => update("quantity", event.target.value.replace(",", "."))} placeholder="0.000000" /></label><label>Harga per unit<input required inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,8})?" value={form.unitPrice} onChange={(event) => update("unitPrice", event.target.value.replace(",", "."))} placeholder="1523.4567" /><small>Isi NAB lengkap dengan desimalnya.</small></label></>}
          <label>Nominal bruto<input required inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" value={form.grossAmount} onChange={(event) => update("grossAmount", event.target.value.replace(",", "."))} placeholder="250000" /><small>Sebelum biaya dan pajak.</small></label>
          <label>Waktu transaksi<input required type="datetime-local" value={form.occurredAt} onChange={(event) => update("occurredAt", event.target.value)} /></label>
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
  voiding,
  onClose,
  onConfirm,
}: {
  target: PortfolioTransaction;
  voiding: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialogRef.current?.showModal(); }, []);

  return (
    <dialog ref={dialogRef} className={`${styles.dialog} ${styles.confirmDialog}`} onCancel={(event) => { event.preventDefault(); if (!voiding) onClose(); }}>
      <div><span>Konfirmasi pembatalan</span><h2>Batalkan transaksi ini?</h2><p>{TYPE_LABELS[target.type]} senilai {amount(target.grossAmount)} akan dikeluarkan dari perhitungan. Riwayatnya tetap disimpan.</p><footer><button type="button" className={styles.ghostButton} onClick={onClose} disabled={voiding}>Kembali</button><button type="button" className={styles.dangerButton} onClick={onConfirm} disabled={voiding}>{voiding ? "Membatalkan…" : "Ya, batalkan"}</button></footer></div>
    </dialog>
  );
}

export default function Portfolio() {
  const [summary, setSummary] = useState<PortfolioSummary | null>(null);
  const [transactions, setTransactions] = useState<PortfolioTransaction[]>([]);
  const [instruments, setInstruments] = useState<PortfolioInstrument[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ editing: PortfolioTransaction | null; type: TransactionType } | null>(null);
  const [voidTarget, setVoidTarget] = useState<PortfolioTransaction | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeSequence = useRef(0);

  const notify = useCallback((kind: Notice["kind"], title: string, message: string) => {
    noticeSequence.current += 1;
    setNotice({ id: noticeSequence.current, kind, title, message });
  }, []);

  useEffect(() => {
    if (notice?.kind !== "success") return;
    const timeout = window.setTimeout(() => setNotice((current) => current?.id === notice.id ? null : current), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const load = useCallback(() => {
    return Promise.all([
      getPortfolioSummary(), getPortfolioTransactions(), getPortfolioInstruments(),
    ]).then(([nextSummary, nextTransactions, nextInstruments]) => {
      setLoadError(null);
      setSummary(nextSummary);
      setTransactions(nextTransactions);
      setInstruments(nextInstruments);
    }).catch((error: unknown) => {
      setLoadError(errorMessage(error));
    }).finally(() => {
      setLoading(false);
    });
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      if (new URLSearchParams(window.location.search).get("add") === "contribution") {
        setDialog({ editing: null, type: "cash_deposit" });
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  const latestDate = useMemo(() => summary === null ? "—" : new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(summary.asOf)), [summary]);

  async function afterSaved(message: string) {
    setDialog(null);
    setLoading(true);
    await load();
    notify("success", "Perubahan tersimpan", message);
  }

  async function confirmVoid() {
    if (voidTarget === null) return;
    setVoiding(true);
    try {
      await voidPortfolioTransaction(voidTarget, crypto.randomUUID());
      setVoidTarget(null);
      setLoading(true);
      await load();
      notify("success", "Transaksi dibatalkan", "Entri tidak dihapus permanen; riwayat audit tetap tersedia.");
    } catch (error) {
      notify("error", "Pembatalan gagal", errorMessage(error));
      if (isOutdated(error)) {
        setVoidTarget(null);
        await load();
      }
    } finally {
      setVoiding(false);
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}><div><span className={styles.eyebrow}><Icon name="portfolio" />Portfolio core · ledger nyata</span><h1>Portofolio</h1><p>Kepemilikan, kas, biaya, dan hasil dihitung dari transaksi yang dapat ditelusuri—tanpa eksekusi otomatis.</p></div><button type="button" onClick={() => setDialog({ editing: null, type: "cash_deposit" })}><Icon name="plus" />Catat transaksi</button></header>
      {loadError && <section className={styles.loadError} role="alert"><div><strong>Data portofolio belum dapat dimuat</strong><p>{loadError}</p></div><button type="button" onClick={() => { setLoading(true); void load(); }}>Coba lagi</button></section>}
      <section className={styles.stats} aria-busy={loading}>
        <article><span>Nilai portofolio</span><strong>{summary ? amount(summary.totalValue) : "—"}</strong><small>Per {latestDate}</small></article>
        <article><span>Unrealized P/L</span><strong className={Number(summary?.unrealizedPnl ?? 0) >= 0 ? styles.positive : styles.negative}>{summary ? amount(summary.unrealizedPnl) : "—"}</strong><small>Harga terakhir atau harga transaksi</small></article>
        <article><span>Kas tercatat</span><strong>{summary ? amount(summary.cashBalance) : "—"}</strong><small>{summary?.transactionCount ?? 0} transaksi aktif</small></article>
      </section>
      <div className={styles.contentGrid}>
        <main>
          <section className={styles.sectionBlock}><div className={styles.sectionHead}><div><span>Snapshot</span><h2>Kepemilikan aktif</h2></div><small>{summary?.holdings.length ?? 0} instrumen</small></div>
            <div className={styles.holdings}>{summary?.holdings.length ? summary.holdings.map((holding) => <article key={holding.instrument.id}><span className={styles.assetMark}>{holding.instrument.symbol?.slice(0, 2) ?? "IU"}</span><div><h3>{holding.instrument.name}</h3><p>{assetClassLabel(holding.instrument.assetClass)} · {holding.quantity} unit</p><small>{holding.priceQuality === "unavailable" ? "Harga memakai transaksi terakhir" : `Harga ${holding.priceQuality} · ${holding.priceAsOf ? new Date(holding.priceAsOf).toLocaleDateString("id-ID") : "—"}`}</small></div><div className={styles.holdingValue}><strong>{amount(holding.currentValue)}</strong><span className={Number(holding.unrealizedPnl) >= 0 ? styles.positive : styles.negative}>{amount(holding.unrealizedPnl)}</span></div></article>) : <div className={styles.emptyState}><Icon name="moon" /><h3>Belum ada kepemilikan</h3><p>Catat pembelian atau subscription pertama. Setoran kas tetap muncul di ringkasan kas.</p></div>}</div>
          </section>
          <section className={styles.sectionBlock}><div className={styles.sectionHead}><div><span>Audit trail</span><h2>Transaksi terbaru</h2></div><small>{transactions.length} entri</small></div>
            <div className={styles.transactions}>{transactions.length ? transactions.map((transaction) => <article key={transaction.id}><div className={styles.transactionMain}><span className={styles.typeBadge}>{TYPE_LABELS[transaction.type]}</span><h3>{transaction.instrument?.name ?? TYPE_LABELS[transaction.type]}</h3><p>{new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(transaction.occurredAt))}{transaction.notes ? ` · ${transaction.notes}` : ""}</p></div><div className={styles.transactionAmount}><strong>{amount(transaction.grossAmount)}</strong><small>Kas {Number(transaction.cashAmount) >= 0 ? "+" : ""}{amount(transaction.cashAmount)}</small></div><div className={styles.rowActions}><button type="button" onClick={() => setDialog({ editing: transaction, type: transaction.type })}>Koreksi</button><button type="button" className={styles.dangerAction} onClick={() => setVoidTarget(transaction)}>Batalkan</button></div></article>) : <div className={styles.emptyState}><h3>Ledger masih kosong</h3><p>Mulai dari setoran kas atau transaksi investasi yang sudah benar-benar terjadi.</p></div>}</div>
          </section>
        </main>
        <aside><Icon name="shield" /><span>Prinsip ledger</span><h2>Koreksi tanpa menghapus jejak.</h2><p>Edit tercatat sebagai perubahan audit. Pembatalan menandai entri tidak aktif, sehingga angka ringkasan pulih tanpa menghilangkan histori.</p><dl><div><dt>Modal tercatat</dt><dd>{summary ? amount(summary.investedAmount) : "—"}</dd></div><div><dt>Realized P/L</dt><dd>{summary ? amount(summary.realizedPnl) : "—"}</dd></div></dl></aside>
      </div>
      {dialog && <TransactionDialog editing={dialog.editing} instruments={instruments} initialType={dialog.type} onClose={() => setDialog(null)} onSaved={(message) => void afterSaved(message)} onError={(message, outdated) => { notify("error", "Penyimpanan gagal", message); if (outdated) void load(); }} />}
      {voidTarget && <VoidDialog target={voidTarget} voiding={voiding} onClose={() => setVoidTarget(null)} onConfirm={() => void confirmVoid()} />}
      {notice && <div className={`${styles.toast} ${styles[notice.kind]}`} role={notice.kind === "error" ? "alert" : "status"} aria-live={notice.kind === "error" ? "assertive" : "polite"}><span>{notice.kind === "success" ? "✓" : "!"}</span><div><strong>{notice.title}</strong><p>{notice.message}</p></div><button type="button" aria-label="Tutup notifikasi" onClick={() => setNotice(null)}>×</button></div>}
    </div>
  );
}
