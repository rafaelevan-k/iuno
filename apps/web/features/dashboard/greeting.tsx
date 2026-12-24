import { toJakartaInput } from "@/lib/format";
import { useAccount } from "@/lib/queries/session";
import { useNow } from "@/lib/use-now";

const DAY = new Intl.DateTimeFormat("id-ID", { dateStyle: "full", timeZone: "Asia/Jakarta" });

function greetingAt(now: number) {
  const hour = Number(toJakartaInput(new Date(now)).slice(11, 13));
  if (hour < 4 || hour >= 18) return "Selamat malam";
  return hour < 11 ? "Selamat pagi" : hour < 15 ? "Selamat siang" : "Selamat sore";
}

/** The time of day in Jakarta, whatever the clock of the device says. */
export function Greeting() {
  const now = useNow();
  const name = useAccount().data?.name.trim().split(/\s+/)[0];
  // The name can be known before React takes over the HTML from the server, which has neither.
  const greeting = now === null ? "Selamat datang" : `${greetingAt(now)}${name ? `, ${name}` : ""}`;
  return (
    <header className="grid gap-3">
      <p className="m-0 min-h-4 font-mono text-xs font-semibold tracking-eyebrow text-iuno-blue-soft uppercase">{now !== null && <time dateTime={toJakartaInput(new Date(now)).slice(0, 10)}>{DAY.format(now)}</time>}</p>
      <h1 className="m-0 font-display text-[clamp(34px,4vw,52px)] leading-tight font-normal tracking-display wrap-anywhere">{greeting}.</h1>
      <p className="m-0 text-sm leading-relaxed text-muted-foreground">Kondisimu sekarang, dan apa yang perlu diperhatikan.</p>
    </header>
  );
}
