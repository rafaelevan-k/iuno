"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Brand } from "@/components/brand";
import { IconDisc } from "@/components/data/icon-disc";
import { Moon, RisingMoon } from "@/components/data/moon";
import { Glints, Sea } from "@/components/sea";
import { Stars, useDayPart } from "@/components/sky";
import { Button } from "@/components/ui/button";
import { getAccount } from "@/lib/auth/account";
import { HOME, loginPath } from "@/lib/auth/redirect";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

const inside = "mx-auto w-[min(1120px,100%-2*max(20px,var(--notch)))]";
const sectionTitle = "m-0 text-[clamp(1.875rem,1.4rem+2vw,3.125rem)] leading-[1.1] font-semibold tracking-hero text-balance";
const sectionText = "m-0 max-w-[56ch] text-lg leading-relaxed text-muted-foreground";

/** What one lot of the made-up share costs, and what someone may have for it. */
const LOT_PRICE = 440_000;
const AMOUNTS = [200_000, 350_000, 500_000];
const rupiah = (amount: number) => formatMoney(String(amount));

/** The same order in which Iuno checks. */
const CHECKS = [
  { title: "Dana darurat dulu", text: "Selama belum cukup untuk satu bulan pengeluaran, sarannya mengisi itu dulu, bukan membeli." },
  { title: "Lalu batas risikomu", text: "Dihitung dari kemampuan dan kenyamananmu menanggung rugi. Yang paling rendah menjadi batas." },
  { title: "Lalu uangnya cukup atau tidak", text: "Minimum pembelian, biaya, dan cadangan kas diperiksa dengan nominal yang benar-benar kamu punya." },
  { title: "Baru pilihannya dibandingkan", text: "Yang tersisa dinilai dengan rumus yang bisa kamu buka, beserta sumber dan tanggal harganya." },
];

const PROMISES = [
  { icon: "search", title: "Setiap angka punya asal", text: "Buka alasan mana pun untuk melihat harga, tanggal, dan rumus di baliknya." },
  { icon: "journal", title: "Kamu bisa mengoreksinya", text: "Tandai pola yang keliru, ubah batasmu, atau matikan yang tidak ingin kamu pakai." },
  { icon: "shield", title: "Keputusannya tetap milikmu", text: "Iuno tidak terhubung ke rekeningmu dan tidak pernah bertransaksi sendiri." },
] as const;

export default function LandingPage() {
  const [isSignedIn, setIsSignedIn] = useState(false);
  useEffect(() => {
    // Without an answer the visitor counts as signed out; the sign-in page checks again.
    getAccount().then((account) => setIsSignedIn(account !== null), () => undefined);
  }, []);
  const productPage = isSignedIn ? HOME : loginPath();

  return (
    <div id="top" data-part={useDayPart()} className="overflow-x-clip bg-background text-foreground">
      <div className="relative isolate bg-[linear-gradient(180deg,var(--color-night),var(--sky)_30%,var(--horizon)_62%,var(--color-night))]">
        <Stars />
        <header className={cn(inside, "flex items-center justify-between gap-6 pt-[calc(24px+env(safe-area-inset-top))] pb-6")}>
          <Brand href="#top" label="Iuno, kembali ke atas" />
          <nav aria-label="Bagian halaman ini" className="ml-auto hidden gap-7 text-sm sm:flex">
            <a href="#cara-kerja" className="inline-flex min-h-touch items-center text-moon-muted-bright transition-colors hover:text-foreground">Cara kerja</a>
            <a href="#prinsip" className="inline-flex min-h-touch items-center text-moon-muted-bright transition-colors hover:text-foreground">Prinsip</a>
          </nav>
          <Button asChild variant="secondary"><Link href={productPage}>{isSignedIn ? "Buka Iuno" : "Masuk"}</Link></Button>
        </header>
        <Hero />
      </div>

      <main>
        <section id="cara-kerja" aria-labelledby="checks" className={cn(inside, "grid scroll-mt-8 gap-x-20 gap-y-12 py-24 sm:py-32 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]")}>
          <div className="grid content-start gap-6">
            <h2 id="checks" className={sectionTitle}>Pertanyaan pertamanya bukan “mana yang paling untung?”</h2>
            <p className={sectionText}>Tetapi apakah keputusan ini cocok dengan hidupmu sekarang. Iuno memeriksa empat hal berurutan, dan berhenti di yang pertama tidak lolos.</p>
          </div>
          <ol className="m-0 grid list-none p-0">
            {CHECKS.map(({ title, text }, index) => (
              <li key={title} className="relative grid grid-cols-[auto_1fr] gap-x-6 pb-10 last:pb-0 not-last:before:absolute not-last:before:top-14 not-last:before:bottom-0 not-last:before:left-6 not-last:before:w-px not-last:before:bg-border">
                <Moon share={(index + 1) / CHECKS.length} className="size-12" />
                <div className="grid gap-1.5 pt-1.5"><h3 className="m-0 text-xl font-strong tracking-title">{title}</h3><p className="m-0 max-w-[48ch] leading-relaxed text-muted-foreground">{text}</p></div>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="assistant" className="bg-night-raised">
          <div className={cn(inside, "grid items-center gap-x-20 gap-y-12 py-24 sm:py-32 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]")}>
            <Conversation />
            <div className="grid content-start gap-6 max-lg:order-first">
              <h2 id="assistant" className={sectionTitle}>Tenang saat pasar sedang bising</h2>
              <p className={sectionText}>Iuno yang menghitung angkanya, AI hanya menyusun kalimatnya. Fakta dari datamu dipisahkan dari kesimpulan, dan kalau datanya kurang, Iuno mengatakannya.</p>
              <p className={sectionText}>Kamu memilih data apa yang boleh dibaca AI, dan semuanya mati sebelum kamu mengizinkan.</p>
            </div>
          </div>
        </section>

        <section id="prinsip" aria-labelledby="promises" className={cn(inside, "grid scroll-mt-8 gap-14 py-24 sm:py-32")}>
          <h2 id="promises" className={cn(sectionTitle, "max-w-[18ch]")}>Bisa diperiksa, bisa dikoreksi</h2>
          <ul className="m-0 grid list-none gap-x-14 gap-y-10 p-0 md:grid-cols-3">
            {PROMISES.map(({ icon, title, text }) => <li key={title} className="grid content-start gap-3"><IconDisc icon={icon} tone="default" /><h3 className="m-0 mt-2 text-xl font-strong tracking-title">{title}</h3><p className="m-0 leading-relaxed text-muted-foreground">{text}</p></li>)}
          </ul>
        </section>

        <section aria-labelledby="start" className="relative isolate overflow-hidden bg-[linear-gradient(180deg,var(--color-night),var(--sky)_45%,var(--horizon))]">
          <Stars />
          <div className="absolute inset-x-0 bottom-0 -z-10 h-1/3"><Sea /></div>
          <div className={cn(inside, "grid justify-items-start gap-7 py-28 sm:py-40")}>
            <h2 id="start" className={cn(sectionTitle, "max-w-[17ch]")}>Mulai dari keadaanmu hari ini</h2>
            <p className="m-0 max-w-[48ch] text-lg leading-relaxed text-moon-muted-bright">Isi kondisi keuangan, profil risiko, dan satu tujuan. Kamu bisa berhenti dan melanjutkannya kapan saja.</p>
            <Button asChild size="lg"><Link href={isSignedIn ? HOME : loginPath("/onboarding")}>{isSignedIn ? "Buka Ringkasan" : "Siapkan Iuno"}</Link></Button>
          </div>
        </section>
      </main>

      <footer className={cn(inside, "flex flex-wrap items-center justify-between gap-x-10 gap-y-4 py-10 text-sm text-muted-foreground")}>
        <Brand href="#top" label="Iuno, kembali ke atas" />
        <p className="m-0 max-w-[60ch]">Iuno membantumu berpikir sebelum memutuskan. Iuno bukan penasihat investasi, dan investasi bisa rugi.</p>
      </footer>
    </div>
  );
}

/** The claim, with the proof below it: the moon fills with what someone has, and Iuno says when that is not enough. */
function Hero() {
  const [amount, setAmount] = useState(AMOUNTS[0]!);
  const share = Math.min(1, amount / LOT_PRICE);
  const missing = LOT_PRICE - amount;
  return (
    <section aria-labelledby="claim" className="relative">
      <div className={cn(inside, "grid items-center gap-x-10 gap-y-12 pt-14 pb-16 sm:pt-20 lg:grid-cols-[minmax(0,1fr)_auto] lg:pb-24")}>
        <div className="grid justify-items-start gap-7">
          <h1 id="claim" className="m-0 text-[clamp(2.5rem,1.5rem+4.4vw,4.75rem)] leading-[1.02] font-semibold tracking-hero">Bukan sinyal beli. <span className="block">Ruang untuk berpikir jernih.</span></h1>
          <p className="m-0 max-w-[50ch] text-lg leading-relaxed text-moon-muted-bright">Iuno memeriksa uang, tujuan, dan risikomu sebelum menyarankan apa pun. Kadang jawabannya: belum perlu membeli.</p>
        </div>
        <RisingMoon share={share} className="mx-auto w-[min(58vw,230px)] lg:mr-8 lg:w-[clamp(260px,26vw,360px)]" />
      </div>

      <div className="relative isolate">
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--horizon),var(--color-night)_25%),var(--color-night)_85%)]"><Sea /></div>
        <Glints className="absolute top-3 right-[max(1.25rem,calc(50%-34rem))] -z-10 hidden w-72 lg:block" style={{ opacity: 0.12 + 0.45 * share }} />
        <div className={cn(inside, "grid grid-cols-1 gap-8 py-14 sm:py-20")}>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <p id="example" className="m-0 text-lg font-medium">Misalnya bulan ini kamu punya</p>
            <div role="group" aria-labelledby="example" className="slide-mark flex flex-wrap gap-1 rounded-lg bg-night/45 p-1 [--mark:var(--color-moon)]">
              {AMOUNTS.map((option) => <button key={option} type="button" aria-pressed={option === amount} onClick={() => setAmount(option)} className="min-h-touch cursor-pointer rounded-md px-3 text-sm font-strong text-moon-muted-bright tabular-nums transition-colors duration-(--duration-slow) hover:text-foreground aria-pressed:bg-moon aria-pressed:text-night xs:px-4">{rupiah(option)}</button>)}
            </div>
          </div>
          <div role="status" className="grid items-end gap-x-14 gap-y-6 lg:min-h-36 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div className="grid gap-3">
              <p className="m-0 text-[clamp(1.75rem,1.3rem+1.8vw,2.75rem)] leading-tight font-semibold tracking-hero">{missing > 0 ? "Kumpulkan uang dulu" : "Pertimbangkan membeli"}</p>
              <p className="m-0 max-w-[56ch] leading-relaxed text-moon-muted-bright">{missing > 0
                ? `Satu lot saham contoh ini harganya ${rupiah(LOT_PRICE)}. Uangmu belum sampai, jadi Iuno menyarankan menyimpannya, bukan mencari yang lebih murah.`
                : `Satu lot saham contoh ini harganya ${rupiah(LOT_PRICE)}. Uangmu cukup, dan sisanya tetap menjadi kas. Kamu yang memutuskan dan membelinya sendiri.`}</p>
            </div>
            <dl className="m-0 flex flex-wrap gap-x-10 gap-y-4">
              <div className="grid gap-1"><dt className="text-sm text-moon-muted-bright">{missing > 0 ? "Masih kurang" : "Sisa kas"}</dt><dd className="m-0 text-2xl font-semibold tabular-nums">{rupiah(Math.abs(missing))}</dd></div>
              {missing > 0 && <div className="grid gap-1"><dt className="text-sm text-moon-muted-bright">Terkumpul</dt><dd className="m-0 text-2xl font-semibold text-moonlight tabular-nums">{Math.round(share * 100)}%</dd></div>}
            </dl>
          </div>
          <p className="m-0 text-xs text-moon-muted-bright">Contoh dengan saham rekaan, dan dana daruratnya dianggap sudah penuh. Terang bulannya sebesar bagian uangmu dari harga satu lot.</p>
        </div>
      </div>
    </section>
  );
}

function Conversation() {
  return (
    <figure className="m-0 grid gap-5">
      <p className="m-0 max-w-[34ch] justify-self-end rounded-2xl rounded-br-xs bg-crater px-5 py-3.5 text-lg leading-snug font-strong shadow-lit">Reksa dana obligasiku turun lagi. Haruskah kujual sekarang?</p>
      <div className="grid gap-5">
        <p className="m-0 text-xl leading-relaxed font-medium text-pretty">Alasan yang kamu tulis saat membeli masih berlaku. Yang berubah adalah harganya, bukan rencanamu.</p>
        {[["Fakta dari datamu", "Nilainya turun 2,8% sejak kamu beli, dan uangnya baru kamu butuhkan 3 tahun lagi."], ["Kesimpulan AI", "Menjual sekarang mengubah penurunan sementara menjadi rugi yang pasti. Bisa keliru, walaupun faktanya benar."]].map(([title, text]) => (
          <div key={title} className="grid gap-1 border-l-2 border-iuno-blue-soft/35 pl-4"><strong className="text-sm font-strong">{title}</strong><span className="leading-relaxed text-muted-foreground">{text}</span></div>
        ))}
      </div>
      <figcaption className="text-xs text-muted-foreground">Contoh percakapan, bukan data sungguhan.</figcaption>
    </figure>
  );
}
