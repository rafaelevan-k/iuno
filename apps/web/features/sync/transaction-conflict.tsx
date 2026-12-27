import type { CreatePortfolioTransaction } from "@iuno/contracts";
import { DateTime, Money } from "@/components/data/values";
import { OnlineButton } from "@/components/online-button";
import { TYPE_LABELS } from "@/features/portfolio/transaction-types";
import { transactionFields } from "./conflict-fields";
import { ConflictImpact } from "./conflict-impact";
import type { Settling } from "./conflict-page";
import { ConflictSection, useNames, versionsOfTransaction, type TransactionConflict } from "./conflict-parts";
import { NothingToChoose, SideChoice } from "./side-choice";
import { VersionTable } from "./version-table";

const Summary = ({ fields: { type, grossAmount, occurredAt } }: { fields: CreatePortfolioTransaction }) => <>{TYPE_LABELS[type]} <Money value={grossAmount} />, <DateTime value={occurredAt} />.</>;

/** A transaction really happened one way, so it is never put together from two versions. `onWrite` is for when neither is right. */
export function TransactionConflictForm({ conflict, onWrite, ...settling }: { conflict: TransactionConflict; onWrite: () => void } & Settling) {
  const fields = transactionFields(useNames(conflict));
  const versions = versionsOfTransaction(conflict);
  const { device, server } = versions;
  const serverVersion = conflict.server?.version ?? null;
  const isSame = device && server ? fields.every(({ text }) => text(device) === text(server)) : device === server;
  if (isSame) return <NothingToChoose serverVersion={serverVersion} {...settling} />;
  return (
    <>
      <ConflictSection title={device && server ? "Yang berbeda" : "Isi transaksinya"}><VersionTable label="Perbandingan versi" fields={fields} versions={versions} /></ConflictSection>
      <ConflictSection title="Dampaknya pada portofolio" about="Dengan versi server, portofoliomu tetap seperti sekarang."><ConflictImpact conflict={conflict} settling={settling.busy} /></ConflictSection>
      <SideChoice
        {...settling}
        serverVersion={serverVersion}
        hint="Cocokkan dengan bukti transaksi dari bank, broker, atau agen reksa danamu."
        about={{
          device: device === null ? "Batalkan transaksinya. Riwayatnya tetap disimpan." : <><Summary fields={device} />{server === null && " Dicatat lagi sebagai transaksi baru."}</>,
          server: server === null ? "Biarkan transaksinya dibatalkan." : <Summary fields={server} />,
        }}
      >
        <OnlineButton size="lg" variant="ghost" disabled={settling.busy} onClick={onWrite}>Ubah manual</OnlineButton>
      </SideChoice>
    </>
  );
}
