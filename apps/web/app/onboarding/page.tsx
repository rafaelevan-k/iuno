"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/icons";
import styles from "./onboarding.module.css";

const steps = ["Persetujuan", "Baseline", "Profil risiko", "Tujuan", "Portofolio"];

export default function OnboardingPage() {
  const [step, setStep] = useState(0);
  return (
    <main className={styles.page}>
      <aside><Link href="/" className={styles.brand}><span /><strong>Iuno</strong></Link><div><span>Fondasi keputusan</span><h1>Kenali batas aman sebelum mencari peluang.</h1><p>Jawabanmu membentuk guardrail yang dapat diubah dan selalu memiliki histori efektif.</p></div><small>Data tersimpan privat · Asia/Jakarta · IDR</small></aside>
      <section>
        <div className={styles.steps}>{steps.map((label,index)=><button type="button" key={label} className={index===step?styles.active:index<step?styles.done:""} onClick={()=>setStep(index)}><i>{index<step?<Icon name="check" />:index+1}</i><span>{label}</span></button>)}</div>
        <div className={styles.formCard}>
          <span className={styles.eyebrow}>Langkah {step+1} dari {steps.length}</span>
          <h2>{["Mulai dengan kendali yang jelas.","Tetapkan baseline finansial.","Pisahkan kemampuan dan kenyamanan risiko.","Beri setiap rupiah sebuah tujuan.","Bangun snapshot pertama."][step]}</h2>
          <p>{["Iuno adalah decision-support, bukan penasihat investasi atau auto-trading. Kamu tetap memegang keputusan akhir.","Nominal rekomendasi hanya aktif setelah cashflow, dana darurat, utang, dan budget tercatat.","Nilai capacity dan willingness dihitung terpisah; nilai terendah menjadi batas awal.","Target, tanggal, prioritas, dan kebutuhan likuiditas membuat analisis lebih relevan.","Impor CSV atau catat transaksi manual. Tidak perlu menghubungkan password broker."][step]}</p>
          <div className={styles.fields}>
            {step===0&&<><label><input type="checkbox" defaultChecked/><span>Saya memahami batas Iuno dan akan memverifikasi keputusan secara mandiri.</span></label><label><input type="checkbox"/><span>Saya menyetujui pemrosesan data sesuai privacy notice.</span></label></>}
            {step===1&&<><label><span>Pemasukan bulanan</span><input defaultValue="Rp3.000.000"/></label><label><span>Pengeluaran wajib</span><input defaultValue="Rp2.200.000"/></label><label><span>Budget investasi</span><input defaultValue="Rp200.000"/></label></>}
            {step===2&&<div className={styles.choiceGrid}>{["Konservatif","Moderat","Agresif"].map((value,index)=><button type="button" className={index===1?styles.selected:""} key={value}>{value}<small>{index===0?"Utamakan stabilitas":index===1?"Seimbang":"Terima fluktuasi tinggi"}</small></button>)}</div>}
            {step===3&&<><label><span>Nama tujuan</span><input defaultValue="Dana jangka panjang"/></label><label><span>Target nominal</span><input defaultValue="Rp10.000.000"/></label><label><span>Tanggal target</span><input type="date" defaultValue="2028-12-31"/></label></>}
            {step===4&&<div className={styles.upload}><Icon name="upload"/><strong>Letakkan CSV transaksi di sini</strong><span>atau mulai dengan input manual setelah onboarding</span><button type="button">Pilih file</button></div>}
          </div>
          <div className={styles.actions}><button type="button" disabled={step===0} onClick={()=>setStep(Math.max(0,step-1))}>Kembali</button>{step<steps.length-1?<button type="button" onClick={()=>setStep(step+1)}>Lanjutkan <Icon name="arrow"/></button>:<Link href="/dashboard">Buka dashboard <Icon name="arrow"/></Link>}</div>
        </div>
      </section>
    </main>
  );
}
