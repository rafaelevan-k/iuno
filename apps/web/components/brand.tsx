import Link from "next/link";
import { Moon } from "@/components/data/moon";
import { cn } from "@/lib/utils";

/** The name with its moon. Say in `label` where it leads. */
export const Brand = ({ href, label, className }: { href: string; label: string; className?: string }) => (
  <Link href={href} aria-label={label} className={cn("flex w-max items-center gap-2.5 text-xl font-semibold tracking-title text-foreground", className)}><Moon share={0.3} className="size-7" />Iuno</Link>
);
