import { cn } from "@/lib/utils";

/** A legal text that scrolls in a box of its own. Focusable, so it also scrolls with the keyboard. */
export const LegalText = ({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) => (
  <div
    role="region"
    aria-label={label}
    tabIndex={0}
    className={cn("max-h-80 overflow-y-auto rounded-md border border-border bg-on-moon/60 px-4 text-sm leading-relaxed text-moon-halo [&_blockquote]:m-0 [&_blockquote]:border-l-2 [&_blockquote]:border-warning [&_blockquote]:pl-4 [&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:text-base [&_h3]:font-strong [&_h3]:text-foreground [&_li]:my-1.5 [&_p]:my-4 [&_p]:whitespace-pre-line [&_strong]:font-strong [&_strong]:text-foreground [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-5", className)}
  >
    {children}
  </div>
);
