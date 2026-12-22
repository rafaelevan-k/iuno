import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const block = "rounded-xl";
const repeat = (count: number, className: string) => Array.from({ length: count }, (_, index) => <Skeleton key={index} className={cn(block, className)} />);
const columns = "grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(250px,.55fr)]";
const rows = <div className="grid gap-3">{repeat(5, "h-22")}</div>;
const stats = <div className="grid gap-3 md:grid-cols-3">{repeat(3, "h-32")}</div>;

const overview = <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,.75fr)]">{repeat(2, "h-96")}</div>;

/** The content below a page's heading, in the shape it will have. */
const SHAPES = {
  dashboard: <>
    {overview}
    <Skeleton className={cn(block, "h-56")} />
    <div className="grid gap-4 md:grid-cols-2">{repeat(2, "h-64")}</div>
  </>,
  overview,
  rows,
  list: <>{stats}<div className={columns}>{rows}<Skeleton className={cn(block, "h-78")} /></div></>,
  detail: <><Skeleton className={cn(block, "h-56")} /><div className={columns}><div className="grid gap-4">{repeat(3, "h-40")}</div><Skeleton className={cn(block, "h-78")} /></div></>,
  chat: <div className={columns}>{repeat(2, "h-[590px]")}</div>,
} as const;

export type SkeletonShape = keyof typeof SHAPES;

/** For a page that shows its own heading while the data loads. */
export function ContentSkeleton({ shape }: { shape: SkeletonShape }) {
  return (
    <div role="status" aria-busy="true" className="grid gap-8">
      <span className="sr-only">Memuat data…</span>
      {SHAPES[shape]}
    </div>
  );
}

/** For `loading.tsx`, before the page itself is there. */
export function PageSkeleton({ shape }: { shape: SkeletonShape }) {
  return (
    <div className="grid gap-8">
      {/* The column must not grow to the widest line: a phone would zoom to fit it, and stay zoomed. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3"><Skeleton className="h-3 w-32" /><Skeleton className="h-11 w-64 max-w-full" /><Skeleton className="h-4 w-[480px] max-w-full" /></div>
      <ContentSkeleton shape={shape} />
    </div>
  );
}
