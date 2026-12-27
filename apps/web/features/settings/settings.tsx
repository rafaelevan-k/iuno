"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import Link from "next/link";
import { useId } from "react";
import { IconDisc } from "@/components/data/icon-disc";
import { Money } from "@/components/data/values";
import { Icon, type IconName } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { InstallButton } from "@/features/install/install-button";
import { REASSESSMENT_REASONS } from "@/features/risk-profile/risk-result";
import { behaviorTab } from "@/lib/behavior-address";
import { formatDate } from "@/lib/format";
import { useInstallWay } from "@/lib/install";
import { useAiUsage } from "@/lib/queries/ai";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useRiskAssessment } from "@/lib/queries/risk-profile";
import { NOTIFICATION_SETTINGS_PAGE } from "@/lib/notification-address";
import { useNotificationSettings } from "@/lib/queries/push";
import { useAccount } from "@/lib/queries/session";
import { useSettings } from "@/lib/queries/settings";
import { useHydrated } from "@/lib/use-hydrated";
import { describeNotifications } from "./notifications-page";
import { FINANCES_PAGE, RISK_PROFILE_PAGE } from "./profile-page";

/** What can be changed, each with how it stands now. */
export function Settings() {
  // The frame of the app may know the account before this page is shown.
  const isHydrated = useHydrated();
  const account = useAccount();
  const baseline = useFinancialBaseline();
  const risk = useRiskAssessment();
  const settings = useSettings();
  const notifications = useNotificationSettings();
  return (
    <div className="grid gap-12">
      <PageHeader title="Pengaturan" about={isHydrated && account.data && <>Masuk sebagai {account.data.name}, {account.data.email}</>} />

      <div className="grid items-start gap-x-14 gap-y-12 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 gap-12">
          <Group title="Profilmu" about="Dasar dari setiap rekomendasi. Setiap perubahan menjadi versi baru, jadi riwayatnya tetap utuh.">
            <Row icon="wallet" title="Kondisi keuangan" href={FINANCES_PAGE}>
              <Current query={baseline} missing="Belum diisi. Rekomendasi membutuhkannya.">
                {(data) => <>Budget investasi <Money value={data.investableBudget} fractionDigits={0} /> per bulan, dana darurat <Money value={data.emergencyFundCurrent} fractionDigits={0} /> dari <Money value={data.emergencyFundTarget} fractionDigits={0} /></>}
              </Current>
            </Row>
            <Row icon="shield" title="Profil risiko" href={RISK_PROFILE_PAGE} needsAttention={(risk.data?.reassessmentReasons.length ?? 0) > 0}>
              <Current query={risk} missing="Belum dinilai. Rekomendasi membutuhkannya.">
                {(data) => data.reassessmentReasons.length > 0
                  ? <>{data.reassessmentReasons.map((reason) => REASSESSMENT_REASONS[reason]).join(" ")} Sebaiknya nilai ulang.</>
                  : <>Batas risiko {data.riskLimitScore} dari 100, dinilai {formatDate(data.effectiveFrom)}</>}
              </Current>
            </Row>
          </Group>

          <Group title="AI dan pola keputusan" about="Keduanya hanya bekerja dalam batas yang kamu izinkan.">
            <Row icon="spark" title="Iuno Assistant" href="/assistant">
              <Current query={settings}>{(data) => data.aiEnabled ? "AI menyala. Data yang dibaca kamu pilih di setiap pertanyaan." : "AI dimatikan. Kamu bisa menyalakannya dari halaman Assistant."}</Current>
            </Row>
            <Row icon="journal" title="Pola di keputusanmu" href={behaviorTab("patterns")}>Pilih pola mana yang boleh dicari, dan koreksi yang keliru.</Row>
          </Group>

          <Group title="Pengingat" about="Selalu tercatat di Iuno. Yang sampai ke perangkatmu kamu pilih sendiri.">
            <Row icon="bell" title="Notifikasi" href={NOTIFICATION_SETTINGS_PAGE}><Current query={notifications}>{describeNotifications}</Current></Row>
          </Group>

          <ThisDevice />
        </div>
        <div className="grid gap-12">
          <MonthlyBudget />
          <p className="m-0 max-w-[62ch] text-sm leading-relaxed text-muted-foreground">Mengubah budget dan model AI, masa simpan data, ekspor, dan menghapus akun belum bisa dilakukan dari halaman ini.</p>
        </div>
      </div>
    </div>
  );
}

function Group({ title, about, children }: { title: string; about: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-5">
      <div className="grid gap-1.5">
        <h2 id={id} className="m-0 text-section font-strong tracking-title">{title}</h2>
        <p className="m-0 max-w-[62ch] text-sm leading-relaxed text-muted-foreground">{about}</p>
      </div>
      <ul className="m-0 grid list-none gap-2 p-0">{children}</ul>
    </section>
  );
}

/** Only where this browser can install Iuno. */
function ThisDevice() {
  const way = useInstallWay();
  if (way === null) return null;
  return (
    <Group title="Perangkat ini" about="Iuno bisa terbuka langsung dari layar utama, tanpa bilah alamat browser.">
      <li className="flex flex-wrap items-center gap-4 rounded-xl bg-card p-5 shadow-lit">
        <IconDisc icon="phone" tone="default" />
        <h3 className="m-0 flex-1 font-strong">Pasang Iuno</h3>
        <InstallButton way={way} />
      </li>
    </Group>
  );
}

function Row({ icon, title, href, needsAttention = false, children }: { icon: IconName; title: string; href: string; needsAttention?: boolean; children: React.ReactNode }) {
  return (
    <li className="group relative flex items-center gap-4 rounded-xl bg-card p-5 shadow-lit transition-colors hover:bg-crater">
      <IconDisc icon={icon} tone={needsAttention ? "warning" : "default"} />
      <div className="grid min-w-0 flex-1 gap-1">
        <h3 className="m-0 font-strong"><Link href={href} className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring">{title}</Link></h3>
        <div className="text-sm leading-relaxed text-muted-foreground">{children}</div>
      </div>
      <Icon name="chevron" className="size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-slow) group-hover:translate-x-1" />
    </li>
  );
}

/** How something stands now. The way to it stays when that cannot be loaded. */
function Current<Data>({ query, missing, children }: { query: UseQueryResult<Data>; missing?: string; children: (data: NonNullable<Data>) => React.ReactNode }) {
  if (query.data === undefined) return query.isError ? "Keadaannya sekarang belum bisa dimuat." : <Skeleton className="my-1 h-4 w-64 max-w-full" />;
  return query.data === null ? missing : children(query.data as NonNullable<Data>);
}

function MonthlyBudget() {
  const id = useId();
  const { data, isError, isFetching, refetch } = useAiUsage();
  if (data === undefined && !isError) return <Skeleton className="h-28 rounded-xl" />;
  return (
    <section aria-labelledby={id} className="grid gap-4">
      <h2 id={id} className="m-0 text-section font-strong tracking-title">Biaya AI bulan ini</h2>
      {data === undefined
        ? <div className="flex flex-wrap items-center gap-4 text-sm"><p className="m-0">Biayanya belum bisa dimuat.</p><Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? "Memuat…" : "Coba lagi"}</Button></div>
        : <>
          <p className="m-0 text-3xl font-semibold tracking-hero tabular-nums"><Money value={data.budget.used} fractionDigits={0} /> <span className="text-base font-normal tracking-normal text-muted-foreground">dari <Money value={data.budget.limit} fractionDigits={0} /></span></p>
          <Progress aria-labelledby={id} value={Number(data.budget.used)} max={Number(data.budget.limit) || 1} />
        </>}
    </section>
  );
}
