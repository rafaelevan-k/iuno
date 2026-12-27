import type { DataHealth, PriceRefresh } from "@iuno/contracts";
import Link from "next/link";
import { Figure } from "@/components/data/figure";
import { DateTime } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { ProviderRow } from "@/components/provider-row";
import { describeApiError } from "@/lib/api/errors";
import { formatDate } from "@/lib/format";
import { useAskForPrices } from "@/lib/queries/health";
import { DATA_SOURCES_PAGE } from "@/lib/settings-address";
import { Figures, HealthSection, type Verdict } from "./health-section";
import { LINK } from "./problems";

/** How old the prices are and where they come from. Which instruments need a look is on the page of the sources. */
export function PriceHealth({ health: { providers, prices, indicators, refresh }, verdict, knownAt }: { health: DataHealth; verdict: Verdict; knownAt?: string | undefined }) {
  const indicatorsWith = (wanted: DataHealth["indicators"][number]["status"]) => indicators.filter(({ status }) => status === wanted).length;
  const counted = [[indicatorsWith("valid"), "terkini"], [indicatorsWith("stale"), "perlu diperbarui"], [indicatorsWith("missing"), "belum dicatat"]] as const;
  return (
    <HealthSection title="Harga dan data" verdict={verdict} knownAt={knownAt}>
      {prices.trackedCount === 0
        ? <p className="m-0 text-muted-foreground">Belum ada instrumen di katalog, jadi belum ada harga yang perlu dijaga.</p>
        : <Figures>
          <Figure term="Harga terkini">{prices.validCount}</Figure>
          <Figure term="Harga usang">{prices.staleCount}</Figure>
          <Figure term="Belum ada harga">{prices.missingCount}</Figure>
          <Figure term="Perlu dicek">{prices.heldCount}</Figure>
        </Figures>}
      {(providers.length > 0 || prices.sources.length > 0) && <ul className="m-0 grid list-none">
        {providers.map((provider) => (
          <ProviderRow key={provider.name} provider={provider}>
            <p className="m-0 text-muted-foreground">Dalam 7 hari: {provider.lastWeek.used} harga didapat, {provider.lastWeek.held} perlu dicek, {provider.lastWeek.failed} kali gagal.{provider.quota !== null && ` Hari ini ${provider.quota.used} dari ${provider.quota.limit} panggilan terpakai.`}</p>
          </ProviderRow>
        ))}
        {prices.sources.map(({ name, instrumentCount, staleCount, oldestDate, latestDate }) => (
          <li key={`prices-${name}`} className="grid gap-1 border-t border-border py-4 first:border-t-0">
            <h3 className="m-0 text-sm font-strong wrap-anywhere">Harga dari {name}</h3>
            <p className="m-0 text-muted-foreground">{instrumentCount} instrumen, {oldestDate === latestDate ? `per ${formatDate(latestDate)}` : `per ${formatDate(oldestDate)} sampai ${formatDate(latestDate)}`}.{staleCount > 0 && ` ${staleCount} sudah usang.`}</p>
          </li>
        ))}
      </ul>}
      <p className="m-0 text-muted-foreground">Indikator ekonomi: {counted.filter(([count]) => count > 0).map(([count, text]) => `${count} ${text}`).join(", ")}. <Link href={DATA_SOURCES_PAGE} className={LINK}>Buka Sumber data</Link></p>
      <Refresh refresh={refresh} />
    </HealthSection>
  );
}

function Refresh({ refresh: { status, availableAt, lastFinishedAt } }: { refresh: PriceRefresh }) {
  const ask = useAskForPrices();
  if (status === "no_source") return <p className="m-0 max-w-[62ch] text-muted-foreground">Belum ada sumber otomatis, jadi semua harga berasal dari yang kamu catat atau <Link href="/explore/import" className={LINK}>impor dari file</Link>.</p>;
  const canAsk = status === "available" && !ask.isPending;
  const until = availableAt !== null && <DateTime value={availableAt} />;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <OnlineButton variant="secondary" aria-disabled={!canAsk} onClick={() => { if (canAsk) ask.mutate(); }}>{status === "running" || ask.isPending ? "Memperbarui harga…" : "Perbarui harga sekarang"}</OnlineButton>
      <p role="status" className="m-0 min-w-0 flex-[1_1_240px] text-muted-foreground">
        {status === "running" && "Iuno sedang bertanya ke sumbernya. Harga baru muncul sendiri di sini."}
        {status === "available" && lastFinishedAt !== null && <>Terakhir diperbarui <DateTime value={lastFinishedAt} />.</>}
        {status === "too_soon" && <>Baru saja diperbarui. Bisa diminta lagi setelah {until}.</>}
        {status === "paused" && <>Sumbernya sedang dijeda karena bermasalah. Bisa diminta lagi setelah {until}.</>}
        {status === "quota_used_up" && <>Kuota hari ini habis. Bisa diminta lagi setelah {until}.</>}
      </p>
      {ask.error !== null && status === "available" && <p role="alert" className="m-0 w-full text-negative">{describeApiError(ask.error)}</p>}
    </div>
  );
}
