"use client";

import { GLOSSARY, searchGlossary, TERM_CATEGORIES, type Term, type TermCategory } from "@iuno/domain/glossary";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states/page-states";
import { TermDetails } from "@/components/term";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const CATEGORIES = Object.entries(TERM_CATEGORIES) as [TermCategory, string][];
/** A term can have the same name as a category. */
const sectionId = (category: TermCategory) => `category-${category}`;

function Entry({ term }: { term: Term }) {
  const { id, term: name, aliases, meaning } = term;
  return (
    <li className="grid gap-x-10 gap-y-3 border-t border-border py-6 first:border-t-0 first:pt-0 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
      <div className="grid content-start gap-1">
        {/* Where a term on another page leads to. */}
        <h3 id={id} tabIndex={-1} className="m-0 scroll-mt-32 text-lg leading-snug font-strong outline-none wrap-anywhere focus:text-iuno-blue-soft">{name}</h3>
        {aliases.length > 0 && <p className="m-0 text-xs leading-relaxed text-muted-foreground">Disebut juga {aliases.join(", ")}</p>}
      </div>
      <div className="grid max-w-[104ch] content-start gap-4 text-sm leading-relaxed">
        <p className="m-0 max-w-[68ch] text-base">{meaning}</p>
        <TermDetails term={term} className="gap-x-10 md:grid-cols-2" />
      </div>
    </li>
  );
}

const Entries = ({ terms, label }: { terms: readonly Term[]; label?: string }) => <ul aria-label={label} className="m-0 grid list-none p-0">{terms.map((term) => <Entry key={term.id} term={term} />)}</ul>;

/** Every term that Iuno explains. Nothing on it is personal or loaded later, so it opens without a connection. */
export function Learn() {
  const [search, setSearch] = useState("");
  const isSearching = search.trim() !== "";
  const found = searchGlossary(search);

  useEffect(() => {
    if (window.location.hash !== "") document.getElementById(window.location.hash.slice(1))?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="grid gap-10">
      <PageHeader title="Belajar istilah" about={`${GLOSSARY.length} istilah investasi yang kamu temui di Iuno. Semua angkanya hanya contoh, dan tidak ada yang menyarankan produk tertentu.`} />

      <div className="grid gap-5">
        <form role="search" aria-label="Cari istilah" className="relative max-w-[34rem]" onSubmit={(event) => event.preventDefault()}>
          <Icon name="search" className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-muted-foreground" />
          <Input type="search" aria-label="Cari istilah" placeholder="Cari, misalnya durasi atau NAB" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} className="pl-9" />
        </form>
        {/* Always there, so a screen reader notices when it changes. */}
        <p role="status" className="m-0 text-sm text-muted-foreground empty:hidden">{isSearching && found.length > 0 && `${found.length} istilah cocok dengan pencarianmu.`}</p>
        {!isSearching && (
          <nav aria-label="Kelompok istilah">
            <ul className="m-0 flex list-none flex-wrap gap-x-6 p-0 text-sm">
              {CATEGORIES.map(([category, label]) => <li key={category}><a href={`#${sectionId(category)}`} className="inline-flex min-h-touch items-center text-iuno-blue-soft underline-offset-4 hover:underline">{label}</a></li>)}
            </ul>
          </nav>
        )}
      </div>

      {!isSearching
        ? <div className="grid gap-14">
          {CATEGORIES.map(([category, label]) => (
            <section key={category} aria-labelledby={sectionId(category)} className="grid gap-6">
              <h2 id={sectionId(category)} className="m-0 scroll-mt-32 text-section font-strong tracking-title">{label}</h2>
              <Entries terms={GLOSSARY.filter((term) => term.category === category)} />
            </section>
          ))}
        </div>
        : found.length > 0
          ? <section aria-labelledby="found-heading" className="grid gap-6"><h2 id="found-heading" className="sr-only">Hasil pencarian</h2><Entries terms={found} /></section>
          : <EmptyState as="h2" icon="search" title="Istilahnya belum ada" description={`Tidak ada istilah yang cocok dengan “${search.trim()}”. Coba kata yang lebih pendek.`} action={<Button variant="secondary" onClick={() => setSearch("")}>Tampilkan semua istilah</Button>} />}
    </div>
  );
}
