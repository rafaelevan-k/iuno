"use client";

import { FormEvent, useState } from "react";
import { Icon } from "@/components/icons";
import styles from "./assistant.module.css";

const prompts = ["Tinjau drawdown obligasi saya", "Apa yang feasible dengan Rp200 ribu?", "Uji skenario jika pendapatan turun"];

export default function Assistant() {
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState(false);
  function submit(event: FormEvent) { event.preventDefault(); if (query.trim()) setSubmitted(true); }

  return (
    <div className={styles.page}>
      <header><span><Icon name="spark" />Grounded analysis</span><h1>Iuno Assistant</h1><p>Tanyakan tentang portofolio, tujuan, risiko, atau keputusanmu. Jawaban Iuno dibatasi oleh fakta yang sudah tervalidasi.</p></header>
      <div className={styles.layout}>
        <section className={styles.chat}>
          <div className={styles.context}><span><i />Konteks tersambung</span><small>Profil · Portofolio · Tujuan · Data EOD</small></div>
          {!submitted ? (
            <div className={styles.empty}>
              <div className={styles.lunarSpark}><Icon name="spark" /></div>
              <h2>Apa yang sedang kamu pertimbangkan?</h2>
              <p>Iuno akan memisahkan fakta, inferensi, risiko, dan hal yang masih perlu dikonfirmasi.</p>
              <div>{prompts.map((prompt) => <button type="button" key={prompt} onClick={() => setQuery(prompt)}>{prompt}<Icon name="arrow" /></button>)}</div>
            </div>
          ) : (
            <div className={styles.conversation}>
              <div className={styles.userMessage}>{query}</div>
              <article className={styles.answer}>
                <span><Icon name="spark" />Analisis awal</span>
                <h2>Belum ada alasan kuat untuk bertindak tergesa-gesa.</h2>
                <p>Drawdown obligasimu masih berada di dalam batas tesis. Sensitivitas durasi memang meningkat, tetapi kebutuhan likuiditas dan horizon saat ini masih mendukung posisi HOLD.</p>
                <div className={styles.factGrid}><div><small>Drawdown</small><strong>−2,8%</strong></div><div><small>Batas review</small><strong>−5,0%</strong></div><div><small>Data</small><strong>EOD valid</strong></div></div>
                <button type="button">Buka decision brief <Icon name="arrow" /></button>
              </article>
            </div>
          )}
          <form onSubmit={submit}>
            <label htmlFor="assistant-query">Pertanyaan untuk Iuno</label>
            <textarea id="assistant-query" value={query} onChange={(event) => { setQuery(event.target.value); setSubmitted(false); }} placeholder="Contoh: Apakah drawdown RDO saya membatalkan tesis?" rows={3} />
            <div><span><Icon name="shield" />Tidak ada transaksi otomatis</span><button type="submit" disabled={!query.trim()}>Analisis <Icon name="arrow" /></button></div>
          </form>
        </section>
        <aside>
          <span>Analysis scope</span><h2>Konteks yang digunakan</h2>
          {["Baseline finansial v3", "Risk profile · Moderat", "3 holdings aktif", "Goal · Jangka panjang", "Market snapshot · 03 Agu"].map((item) => <div key={item}><Icon name="check" />{item}</div>)}
          <p>Journal perilaku tidak disertakan untuk analisis ini.</p>
        </aside>
      </div>
    </div>
  );
}
