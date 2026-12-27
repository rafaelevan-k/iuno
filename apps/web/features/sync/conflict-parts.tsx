import type { SyncConflict } from "@iuno/contracts";
import { useId } from "react";
import { fieldsOfEntry, fieldsOfTransaction } from "@/lib/offline/fields";
import type { Pending } from "@/lib/offline/pending";
import { useGoals } from "@/lib/queries/goals";
import { useInstruments } from "@/lib/queries/instruments";
import type { Names } from "./conflict-fields";

export type TransactionConflict = Extract<SyncConflict, { entity: "transaction" }>;
export type EntryConflict = Extract<SyncConflict, { entity: "journal_entry" }>;

export const versionsOfTransaction = ({ device, server, base }: TransactionConflict) => ({ device, base, server: server && fieldsOfTransaction(server) });
export const versionsOfEntry = ({ device, server, base }: EntryConflict) => ({ device, base, server: server && fieldsOfEntry(server) });

/** The change that did not go through, so that lists show it like every other one. */
export const asPending = (conflict: SyncConflict): Pending => ({
  entity: conflict.entity,
  entityId: conflict.entityId,
  id: conflict.id,
  status: "conflict",
  kind: conflict.device === null ? "delete" : "update",
  problem: null,
  createdAt: Date.parse(conflict.createdAt),
  retryAt: Infinity,
  canDiscard: false,
  seen: conflict.server,
  data: conflict.device,
} as Pending);

/** What the IDs in the versions of this conflict stand for. */
export function useNames({ server }: SyncConflict): Names {
  const instruments = useInstruments().data;
  const goals = useGoals().data;
  return {
    instrument: (id) => (server?.instrument?.id === id ? server.instrument : instruments?.find((item) => item.id === id))?.name,
    goal: (id) => goals?.find((goal) => goal.id === id)?.name,
  };
}

export function ConflictSection({ title, about, children }: { title: string; about?: string | undefined; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid min-w-0 content-start gap-5">
      <div className="grid gap-2">
        <h2 id={id} className="m-0 text-section font-strong tracking-title">{title}</h2>
        {about && <p className="m-0 max-w-[68ch] text-sm leading-relaxed text-muted-foreground">{about}</p>}
      </div>
      {children}
    </section>
  );
}
