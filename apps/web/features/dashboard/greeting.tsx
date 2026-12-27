import { dayPartAt, type DayPart } from "@/lib/day-part";
import { toJakartaInput } from "@/lib/format";
import { useAccount } from "@/lib/queries/session";
import { useNow } from "@/lib/use-now";

const DAY = new Intl.DateTimeFormat("id-ID", { dateStyle: "full", timeZone: "Asia/Jakarta" });
const GREETINGS = { morning: "Selamat pagi", day: "Selamat siang", evening: "Selamat sore", night: "Selamat malam" } as const satisfies Record<DayPart, string>;

export function Greeting({ headingRef }: { headingRef?: React.Ref<HTMLHeadingElement> }) {
  const now = useNow();
  const name = useAccount().data?.name.trim().split(/\s+/)[0];
  // The name can be known before React takes over the HTML from the server, which has neither.
  const greeting = now === null ? "Selamat datang" : `${GREETINGS[dayPartAt(now)]}${name ? `, ${name}` : ""}`;
  return (
    <header className="grid gap-x-6 gap-y-0.5 sm:flex sm:items-baseline sm:justify-between">
      <h1 ref={headingRef} tabIndex={-1} className="m-0 text-page font-strong tracking-title wrap-anywhere outline-none">{greeting}</h1>
      <p className="m-0 min-h-[1lh] text-sm text-muted-foreground sm:shrink-0">{now !== null && <time dateTime={toJakartaInput(new Date(now)).slice(0, 10)}>{DAY.format(now)}</time>}</p>
    </header>
  );
}
