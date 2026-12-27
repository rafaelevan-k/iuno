"use client";

import type { Term as Explained, TermId } from "@iuno/domain/glossary";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** The page where every term is explained. */
export const LEARN_PAGE = "/learn";

/** What goes with the meaning of a term, wherever it is explained. */
export function TermDetails({ term: { example, misunderstanding }, className }: { term: Explained; className?: string }) {
  return (
    <dl className={cn("m-0 grid gap-3", className)}>
      <div className="grid content-start gap-0.5"><dt className="text-xs text-muted-foreground">Contoh</dt><dd className="m-0">{example}</dd></div>
      <div className="grid content-start gap-0.5"><dt className="text-xs text-muted-foreground">Sering disalahpahami</dt><dd className="m-0">{misunderstanding}</dd></div>
    </dl>
  );
}

/** Loaded when a term is first opened, so that no page carries the whole glossary. Works without a connection: it is a file of the app. */
const useGlossary = (enabled: boolean) =>
  useQuery({ queryKey: ["glossary"], queryFn: async () => (await import("@iuno/domain/glossary")).GLOSSARY, enabled, staleTime: Infinity });

function Explanation({ id, onLeave }: { id: TermId; onLeave: () => void }) {
  const { data, isError, isFetching, refetch } = useGlossary(true);
  const term = data?.find((candidate) => candidate.id === id);
  if (term !== undefined) {
    return (
      <>
        <strong className="text-base font-strong">{term.term}</strong>
        <p className="m-0">{term.meaning}</p>
        <TermDetails term={term} />
        <Link href={`${LEARN_PAGE}#${id}`} onClick={onLeave} className="justify-self-start text-iuno-blue-soft underline underline-offset-4">Buka daftar istilah</Link>
      </>
    );
  }
  if (isError && !isFetching) return <><p className="m-0">Penjelasannya belum dapat dimuat.</p><Button variant="secondary" className="justify-self-start" onClick={() => void refetch()}>Coba lagi</Button></>;
  return <><span className="sr-only">Memuat penjelasan…</span><Skeleton className="h-5 w-1/2" /><Skeleton className="h-16" /><Skeleton className="h-16" /></>;
}

/**
 * A word on a page that explains itself when it is clicked, touched, or opened
 * with the keyboard. Only for text that is not part of a link, a button, or a
 * label. Which terms there are is in `@iuno/domain/glossary`.
 */
export function Term({ id, className, children }: { id: TermId; className?: string; children: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const textId = useId();
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      {/* The area to touch reaches past the word, so that the text around it keeps its lines. */}
      <PopoverTrigger data-slot="term" className={cn("relative inline-block cursor-pointer rounded-xs border-0 bg-transparent p-0 text-left text-inherit [font:inherit] underline decoration-muted-foreground/70 decoration-dotted underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-3 hover:decoration-solid", className)}>
        {children}
      </PopoverTrigger>
      {/* Above a drawer or a dialog that has the word in it. The focus goes to the text, not past it to the link. */}
      <PopoverContent
        align="start"
        aria-label={`Penjelasan ${children}`}
        aria-describedby={textId}
        onOpenAutoFocus={(event) => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}
        className="z-110 max-h-(--radix-popover-content-available-height) overflow-y-auto"
      >
        <div id={textId} aria-live="polite" className="grid gap-3 text-sm leading-relaxed"><Explanation id={id} onLeave={() => setIsOpen(false)} /></div>
      </PopoverContent>
    </Popover>
  );
}
