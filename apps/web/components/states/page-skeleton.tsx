import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const repeat = (count: number, className: string) => Array.from({ length: count }, (_, index) => <Skeleton key={index} className={cn("rounded-xl", className)} />);
/** Lines of text, the last one shorter. */
const lines = (count: number) => <div className="grid gap-3">{Array.from({ length: count }, (_, index) => <Skeleton key={index} className={cn("h-4", index === count - 1 && "w-3/5")} />)}</div>;
const amount = <div className="grid gap-3"><Skeleton className="h-4 w-32" /><Skeleton className="h-12 w-72 max-w-full" /></div>;
const rows = <div className="grid gap-3">{repeat(5, "h-24")}</div>;

/** The content below a page's heading, in the shape it will have. */
const SHAPES = {
  dashboard: <>{amount}<Skeleton className="h-64 rounded-xl" /><div className="grid gap-x-14 gap-y-10 xl:grid-cols-2">{lines(4)}{lines(4)}</div></>,
  overview: <div className="grid items-start gap-x-14 gap-y-10 xl:grid-cols-[minmax(0,1fr)_320px]"><Skeleton className="h-96 rounded-xl" />{lines(5)}</div>,
  rows,
  list: <>{amount}{rows}</>,
  detail: <div className="grid items-start gap-x-14 gap-y-10 xl:grid-cols-[minmax(0,1fr)_320px]"><div className="grid gap-10"><Skeleton className="h-52 rounded-xl" />{lines(3)}{lines(3)}</div>{lines(5)}</div>,
  chat: <div className="grid items-start gap-x-14 gap-y-10 xl:grid-cols-[minmax(0,1fr)_320px]"><div className="grid gap-5"><Skeleton className="h-10 w-80 max-w-full" /><Skeleton className="h-40 rounded-xl" />{lines(2)}</div>{lines(5)}</div>,
} as const;

export type SkeletonShape = keyof typeof SHAPES;

/** For a page that shows its own heading while the data loads. */
export function ContentSkeleton({ shape }: { shape: SkeletonShape }) {
  return (
    <div role="status" aria-busy="true" className="grid gap-10">
      <span className="sr-only">Memuat data…</span>
      {SHAPES[shape]}
    </div>
  );
}

/** For `loading.tsx`, before the page itself is there. */
export function PageSkeleton({ shape }: { shape: SkeletonShape }) {
  return (
    <div className="grid gap-10">
      {/* The column must not grow to the widest line: a phone would zoom to fit it, and stay zoomed. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3"><Skeleton className="h-9 w-52 max-w-full" /><Skeleton className="h-4 w-[420px] max-w-full" /></div>
      <ContentSkeleton shape={shape} />
    </div>
  );
}
