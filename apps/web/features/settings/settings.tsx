"use client";

import type { Settings as SettingsData } from "@iuno/contracts";
import type { UseQueryResult } from "@tanstack/react-query";
import Link from "next/link";
import { useId } from "react";
import { IconDisc } from "@/components/data/icon-disc";
import { DateTime, Money } from "@/components/data/values";
import { Icon, type IconName } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { SkeletonText } from "@/components/ui/skeleton";
import { InstallButton } from "@/features/install/install-button";
import { REASSESSMENT_REASONS } from "@/features/risk-profile/risk-result";
import { AI_FAILURE_REASONS } from "@/lib/ai-reasons";
import { behaviorTab } from "@/lib/behavior-address";
import { formatDate } from "@/lib/format";
import { useInstallWay } from "@/lib/install";
import { useAiUsage } from "@/lib/queries/ai";
import { useDataSources } from "@/lib/queries/data-sources";
import { useFinancialBaseline } from "@/lib/queries/financial-baseline";
import { useRiskAssessment } from "@/lib/queries/risk-profile";
import { NOTIFICATION_SETTINGS_PAGE } from "@/lib/notification-address";
import { useAccountDeletion } from "@/lib/queries/privacy";
import { useNotificationSettings } from "@/lib/queries/push";
import { useAccount } from "@/lib/queries/session";
import { useSettings } from "@/lib/queries/settings";
import { AI_SETTINGS_PAGE, DATA_SOURCES_PAGE, LIMITS_PAGE, PRIVACY_PAGE, SECURITY_PAGE } from "@/lib/settings-address";
import { describeNotifications } from "./notifications-page";
import { FINANCES_PAGE, RISK_PROFILE_PAGE } from "./profile-page";

/** What can be changed, each with how it stands now. */
export function Settings() {
  const account = useAccount();
  const baseline = useFinancialBaseline();
  const risk = useRiskAssessment();
  const settings = useSettings();
  const usage = useAiUsage();
  const sources = useDataSources();
  const notifications = useNotificationSettings();
  const deletion = useAccountDeletion().data?.deletion;
  const openPrices = sources.data === undefined ? 0 : sources.data.prices.outdated.length + sources.data.prices.held.length;
  return (
    <div className="grid gap-12">
      <PageHeader title="Pengaturan" about={account.data ? <>Masuk sebagai {account.data.name}, {account.data.email}</> : !account.isError && <SkeletonText like="Masuk sebagai nama, nama@contoh.id" />} />

      <div className="grid max-w-[760px] gap-12">
        <Group title="Profilmu" about="Dasar dari setiap rekomendasi. Setiap perubahan menjadi versi baru, jadi riwayatnya tetap utuh.">
          <Row icon="wallet" title="Kondisi keuangan" href={FINANCES_PAGE}>
            <Current query={baseline} like="Budget investasi Rp 1.000.000 per bulan, dana darurat Rp 1.000.000 dari Rp 10.000.000" missing="Belum diisi. Rekomendasi membutuhkannya.">
              {(data) => <>Budget investasi <Money value={data.investableBudget} fractionDigits={0} /> per bulan, dana darurat <Money value={data.emergencyFundCurrent} fractionDigits={0} /> dari <Money value={data.emergencyFundTarget} fractionDigits={0} /></>}
            </Current>
          </Row>
          <Row icon="activity" title="Profil risiko" href={RISK_PROFILE_PAGE} needsAttention={(risk.data?.reassessmentReasons.length ?? 0) > 0}>
            <Current query={risk} like="Batas risiko 50 dari 100, dinilai 31 Des 2030" missing="Belum dinilai. Rekomendasi membutuhkannya.">
              {(data) => data.reassessmentReasons.length > 0
                ? <>{data.reassessmentReasons.map((reason) => REASSESSMENT_REASONS[reason]).join(" ")} Sebaiknya nilai ulang.</>
                : <>Batas risiko {data.riskLimitScore} dari 100, dinilai {formatDate(data.effectiveFrom)}</>}
            </Current>
          </Row>
        </Group>

        <Group title="Rekomendasi" about="Apa yang boleh disarankan, siapa yang menulisnya, dan dari mana angkanya.">
          <Row icon="target" title="Batas investasi" href={LIMITS_PAGE}>
            <Current query={settings} like="Belum ada larangan, cadangan kas Rp 1.000.000">{(data) => <>{describeExclusions(data)}, cadangan kas <Money value={data.cashBuffer} fractionDigits={0} /></>}</Current>
          </Row>
          <Row icon="spark" title="AI" href={AI_SETTINGS_PAGE} needsAttention={usage.data !== undefined && usage.data.obstacle !== null && usage.data.obstacle !== "turned_off"}>
            <Current query={usage} like="Nama model AI, terpakai Rp 10.000 dari Rp 100.000 bulan ini">
              {({ obstacle, model, budget }) => obstacle === "turned_off" ? "Dimatikan. Tidak ada data yang dikirim."
                : obstacle !== null ? <>Belum bisa dipakai, karena {AI_FAILURE_REASONS[obstacle]}.</>
                : <>{model.name}, terpakai <Money value={budget.used} fractionDigits={0} /> dari <Money value={budget.limit} fractionDigits={0} /> bulan ini</>}
            </Current>
          </Row>
          <Row icon="journal" title="Pola di keputusanmu" href={behaviorTab("patterns")}>Pilih pola mana yang boleh dicari, dan koreksi yang keliru.</Row>
          <Row icon="sync" title="Sumber data" href={DATA_SOURCES_PAGE} needsAttention={openPrices > 0}>
            <Current query={sources} like="Harga 10 instrumen masih baru">{({ prices: { trackedCount } }) => openPrices > 0 ? `${openPrices} harga perlu dilihat` : trackedCount === 0 ? "Belum ada instrumen di katalog" : `Harga ${trackedCount} instrumen masih baru`}</Current>
          </Row>
        </Group>

        <Group title="Akun" about="Siapa yang bisa masuk, apa yang sampai ke perangkatmu, dan apa yang terjadi dengan datamu.">
          <Row icon="shield" title="Keamanan" href={SECURITY_PAGE}>
            <Current query={account} like="Verifikasi dua langkah mati">{({ twoFactorEnabled }) => `Verifikasi dua langkah ${twoFactorEnabled ? "menyala" : "mati"}`}</Current>
          </Row>
          <Row icon="bell" title="Notifikasi" href={NOTIFICATION_SETTINGS_PAGE}><Current query={notifications} like="5 dari 10 jenis menyala, jam tenang 21.00-07.00 WIB.">{describeNotifications}</Current></Row>
          <Row icon="lock" title="Privasi dan data" href={PRIVACY_PAGE} needsAttention={Boolean(deletion)}>
            {deletion ? <>Akunmu dihapus pada <DateTime value={deletion.scheduledFor} /></> : "Persetujuan, masa simpan, ekspor, dan hapus akun."}
          </Row>
        </Group>

        <ThisDevice />
      </div>
    </div>
  );
}

function describeExclusions({ excludedInstrumentIds, excludedIssuers }: SettingsData) {
  const count = excludedInstrumentIds.length + excludedIssuers.length;
  return count === 0 ? "Belum ada larangan" : `${count} larangan`;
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

/** How something stands now. The way to it stays when that cannot be loaded. `like` is about as long as what will be there. */
function Current<Data>({ query, like, missing, children }: { query: UseQueryResult<Data>; like: string; missing?: string; children: (data: NonNullable<Data>) => React.ReactNode }) {
  if (query.data === undefined) return query.isError ? "Keadaannya sekarang belum bisa dimuat." : <SkeletonText like={like} />;
  return query.data === null ? missing : children(query.data as NonNullable<Data>);
}
