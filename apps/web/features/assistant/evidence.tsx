import type { AssistantFact, AssistantSent, AssistantStatement } from "@iuno/contracts";
import { useId } from "react";
import { DateTime } from "@/components/data/values";
import { DATA_KINDS } from "./data-kinds";

function Fact({ fact: { label, value, asOf, source }, name }: { fact: AssistantFact; name?: string | null }) {
  return (
    <li className="grid min-w-0 gap-0.5 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground first:border-t-0 first:pt-0">
      <p className="m-0 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm text-foreground">
        <span className="min-w-0 wrap-anywhere">{label}{name != null && <span className="text-muted-foreground">, {name}</span>}</span>
        <strong className="font-strong wrap-anywhere">{value}</strong>
      </p>
      <p className="m-0 wrap-anywhere">{source !== null && `Harga dari ${source}, `}<DateTime value={asOf} /></p>
    </li>
  );
}

const Entry = ({ writtenAt }: { writtenAt: string }) => <li className="text-sm leading-relaxed">Entri jurnal dari <DateTime value={writtenAt} /></li>;
const Term = ({ term, meaning }: { term: string; meaning: string }) => <li className="grid gap-0.5 text-sm leading-relaxed"><strong className="font-strong">{term}</strong><span className="text-muted-foreground">{meaning}</span></li>;

const SUMMARY = "flex min-h-touch cursor-pointer items-center text-iuno-blue-soft underline-offset-4 hover:underline";
const LIST = "m-0 mb-2 grid list-none gap-3 rounded-lg bg-crater/50 p-4";

/** Opens to what a statement rests on. Shows nothing for one that rests on nothing. */
function Evidence({ refs, sent }: { refs: readonly string[]; sent: AssistantSent | null }) {
  const named = <Item extends { ref: string }>(items: readonly Item[] = []) => items.filter(({ ref }) => refs.includes(ref));
  const [facts, journal, terms] = [named(sent?.facts), named(sent?.journal), named(sent?.terms)];
  const count = facts.length + journal.length + terms.length;
  if (count === 0) return null;
  return (
    <details className="group text-sm">
      <summary className={SUMMARY}><span className="group-open:hidden">Lihat {count} data di baliknya</span><span className="hidden group-open:inline">Tutup datanya</span></summary>
      <ul className={LIST}>
        {facts.map((fact) => <Fact key={fact.ref} fact={fact} name={fact.about?.name ?? null} />)}
        {journal.map((entry) => <Entry key={entry.ref} {...entry} />)}
        {terms.map(({ ref, term, meaning }) => <Term key={ref} term={term} meaning={meaning} />)}
      </ul>
    </details>
  );
}

type StatementsProps = { title: string; note?: string; statements: readonly AssistantStatement[]; sent: AssistantSent | null };

/** One part of an answer, each statement with what it rests on. Shows nothing without any. */
export function Statements({ title, note, statements, sent }: StatementsProps) {
  const id = useId();
  if (statements.length === 0) return null;
  return (
    <section aria-labelledby={id} className="grid min-w-0 gap-3">
      <div className="grid gap-0.5"><h3 id={id} className="m-0 text-base font-strong">{title}</h3>{note && <p className="m-0 text-xs leading-relaxed text-muted-foreground">{note}</p>}</div>
      <ul className="m-0 grid list-none gap-3 p-0">
        {statements.map(({ text, refs }, index) => (
          <li key={`${index} ${text}`} className="grid min-w-0 gap-1 border-l-2 border-iuno-blue-soft/35 pl-4">
            <p className="m-0 max-w-[70ch] text-base leading-relaxed wrap-anywhere">{text}</p>
            <Evidence refs={refs} sent={sent} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The answer itself, larger than its parts. */
export const Conclusion = ({ statement: { text, refs }, sent }: { statement: AssistantStatement; sent: AssistantSent | null }) => (
  <div className="grid min-w-0 gap-1"><p className="m-0 max-w-[62ch] text-xl leading-relaxed font-medium wrap-anywhere text-pretty">{text}</p><Evidence refs={refs} sent={sent} /></div>
);

/** What a fact is about; those about the user come first. */
function groupByName(facts: readonly AssistantFact[]): [string, AssistantFact[]][] {
  const groups = new Map<string, AssistantFact[]>([["Umum", []]]);
  for (const fact of facts) {
    const name = fact.about?.name ?? "Umum";
    groups.set(name, [...groups.get(name) ?? [], fact]);
  }
  return [...groups].filter(([, group]) => group.length > 0);
}

/** Everything that left Iuno for one question. */
export function SentData({ sent }: { sent: AssistantSent }) {
  const { providers, dataKinds, facts, journal, terms, earlierMessages } = sent;
  const names = providers.map(({ name }) => name).join(" dan ");
  return (
    <details className="group border-t border-border pt-2 text-sm">
      <summary className={SUMMARY}><span className="group-open:hidden">Lihat semua yang dikirim ke {names}</span><span className="hidden group-open:inline">Tutup daftar yang dikirim</span></summary>
      <div className="grid gap-4 pb-2">
        <ul className="m-0 grid list-disc gap-1 pl-5 leading-relaxed text-muted-foreground">
          <li>Pertanyaanmu, persis seperti yang kamu tulis.</li>
          {earlierMessages > 0 && <li>{earlierMessages} pertanyaan sebelumnya di percakapan ini, dengan ringkasan jawabannya.</li>}
          <li>{dataKinds.length === 0 ? "Tidak ada data tentang kamu." : `${facts.length + journal.length} data dari ${dataKinds.map((kind) => DATA_KINDS[kind].label.toLowerCase()).join(", ")}.`}</li>
        </ul>
        {groupByName(facts).map(([name, group]) => (
          <section key={name} aria-label={`Data: ${name}`} className="grid gap-2">
            <h4 className="m-0 text-sm font-strong wrap-anywhere">{name}</h4>
            <ul className={LIST}>{group.map((fact) => <Fact key={fact.ref} fact={fact} />)}</ul>
          </section>
        ))}
        {journal.length > 0 && <section aria-label="Jurnal yang dikirim" className="grid gap-2"><h4 className="m-0 text-sm font-strong">Jurnal</h4><ul className={LIST}>{journal.map((entry) => <Entry key={entry.ref} {...entry} />)}</ul></section>}
        {terms.length > 0 && <section aria-label="Istilah yang dikirim" className="grid gap-2"><h4 className="m-0 text-sm font-strong">Istilah dari daftar Iuno</h4><ul className={LIST}>{terms.map(({ ref, term, meaning }) => <Term key={ref} term={term} meaning={meaning} />)}</ul></section>}
      </div>
    </details>
  );
}
