import Link from "next/link";
import { ErrorState } from "@/components/states/page-states";
import { Skeleton } from "@/components/ui/skeleton";
import { describeApiError } from "@/lib/api/errors";
import { cn } from "@/lib/utils";

type SectionProps = {
  id: string;
  title: string;
  /** The page with everything about it. */
  link?: { href: string; label: string };
  className?: string;
  children: React.ReactNode;
};

/** A part of the dashboard. Each one loads by itself, so one that fails leaves the others alone. */
export function Section({ id, title, link, className, children }: SectionProps) {
  return (
    <section aria-labelledby={id} className={cn("grid min-w-0 content-start gap-3", className)}>
      <div className="flex min-h-touch flex-wrap items-center justify-between gap-x-4">
        <h2 id={id} className="m-0 text-section font-strong tracking-title">{title}</h2>
        {link && <Link href={link.href} className="inline-flex min-h-touch shrink-0 items-center text-sm font-medium text-iuno-blue-soft underline-offset-4 hover:underline">{link.label}</Link>}
      </div>
      {children}
    </section>
  );
}

type Loaded<Data> = { data: Data | undefined; error: unknown; isFetching: boolean; refetch: () => unknown };

/** What is there while something loads and after it failed. Data from before stays on screen. */
export function Loading<Data>({ query, what, className, children }: {
  query: Loaded<Data>;
  /** As in "Tujuan belum dapat dimuat". */
  what: string;
  /** About as high as the content, so the page does not jump. */
  className: string;
  children: (data: Data) => React.ReactNode;
}) {
  const { data, error, isFetching, refetch } = query;
  return (
    <>
      {error !== null && <ErrorState as="h3" title={data === undefined ? `${what} belum dapat dimuat` : `${what} belum dapat diperbarui`} description={describeApiError(error)} retrying={isFetching} onRetry={() => void refetch()} />}
      {data !== undefined ? children(data) : error === null && <Skeleton role="status" aria-busy="true" aria-label={`Memuat ${what.toLowerCase()}`} className={cn("rounded-xl", className)} />}
    </>
  );
}
