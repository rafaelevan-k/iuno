import { useId } from "react";
import { DateTime } from "@/components/data/values";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { describeApiError } from "@/lib/api/errors";

type Verdict = "good" | "problem" | "off" | "missing" | "unknown";
const VERDICTS: Record<Verdict, { label: string; variant: React.ComponentProps<typeof Badge>["variant"] }> = {
  good: { label: "Baik", variant: "positive" },
  problem: { label: "Perlu dilihat", variant: "warning" },
  off: { label: "Tidak aktif", variant: "neutral" },
  missing: { label: "Belum disiapkan", variant: "neutral" },
  unknown: { label: "Belum bisa dicek", variant: "neutral" },
};

type SectionProps = { id?: string; title: string; verdict: Verdict; /** When this is from, if it could not be checked since. */ knownAt?: string | undefined; children: React.ReactNode };

/** One part of Iuno: how it does, and the facts behind that. */
export function HealthSection({ id, title, verdict, knownAt, children }: SectionProps) {
  const ownId = useId();
  const { label, variant } = VERDICTS[knownAt === undefined ? verdict : "unknown"];
  return (
    <section aria-labelledby={id ?? ownId} className="grid min-w-0 gap-5 text-sm leading-relaxed">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id={id ?? ownId} tabIndex={-1} className="m-0 scroll-my-32 text-section font-strong tracking-title outline-none">{title}</h2>
        <Badge variant={variant}>{label}</Badge>
      </div>
      {knownAt !== undefined && <p className="m-0 text-muted-foreground">Pemeriksaan terbaru belum berhasil. Ini keadaannya pada <DateTime value={knownAt} />.</p>}
      {children}
    </section>
  );
}

/** The check itself failed. That says nothing about what it would have checked. */
export function NotChecked({ title, about, query: { error, isFetching, refetch } }: { title: string; about: string; query: { error: Error | null; isFetching: boolean; refetch: () => unknown } }) {
  return (
    <HealthSection title={title} verdict="unknown">
      <div role="alert" className="grid justify-items-start gap-4">
        <p className="m-0 max-w-[62ch]">{describeApiError(error)} {about}</p>
        <Button variant="secondary" aria-disabled={isFetching} onClick={() => { if (!isFetching) void refetch(); }}>{isFetching ? "Mengecek…" : "Cek lagi"}</Button>
      </div>
    </HealthSection>
  );
}

export const Figures = ({ children }: { children: React.ReactNode }) => <dl className="m-0 grid gap-x-6 gap-y-5 2xs:grid-cols-2 sm:grid-cols-4">{children}</dl>;
export type { Verdict };
