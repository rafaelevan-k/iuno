import type { AssistantAnswer, AssistantDataKind, AssistantGap, AssistantMessage } from "@iuno/contracts";
import Link from "next/link";
import { useId } from "react";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { requestAddress } from "@/features/recommendations/request-address";
import { SCENARIOS_PAGE } from "@/features/scenarios/scenario-address";
import { formatDate, formatMoney } from "@/lib/format";
import { DATA_KINDS, stepFor } from "./data-kinds";
import { Conclusion, Statements } from "./evidence";

export type AnswerActions = {
  /** The kinds that go along with the next question. */
  kinds: readonly AssistantDataKind[];
  onShare: (kind: AssistantDataKind) => void;
  /** Writes a question down without sending it. */
  onSuggest: (question: string) => void;
};

type AnswerProps = AnswerActions & { answer: AssistantAnswer; sent: AssistantMessage["sent"]; /** Only the newest answer can be acted on. */ isLatest: boolean };

export function Answer({ answer, sent, isLatest, kinds, onShare, onSuggest }: AnswerProps) {
  switch (answer.outcome) {
    case "out_of_scope":
      return <p className="m-0 text-sm leading-relaxed">Assistant hanya menjawab tentang portofolio, tujuan, dan kondisi keuanganmu, simulasi, serta istilah investasi. Pertanyaan ini di luar itu.</p>;
    case "recommendation": {
      const { amount, instrument } = answer;
      const about = [amount !== null && formatMoney(amount), instrument?.name].filter(Boolean).join(" dan ");
      return (
        <div className="grid justify-items-start gap-3">
          <p className="m-0 text-sm leading-relaxed">Apa yang dibeli tidak diputuskan lewat percakapan. Rekomendasi Iuno memeriksa batas risiko, dana darurat, biaya, dan minimum pembelian lebih dulu.{about !== "" && ` ${about} dari pertanyaanmu sudah diisikan.`}</p>
          <Button asChild><Link href={requestAddress({ amount: amount ?? undefined, instrumentIds: instrument === null ? [] : [instrument.id] })}><Icon name="spark" />Minta rekomendasi</Link></Button>
        </div>
      );
    }
    case "insufficient_data":
      return (
        <div className="grid gap-4">
          <p className="m-0 text-sm leading-relaxed">Datanya belum cukup untuk menjawab ini. Tidak ada yang dikirim ke AI, jadi tidak ada biaya.</p>
          <Gaps gaps={answer.missing} isLatest={isLatest} kinds={kinds} onShare={onShare} />
        </div>
      );
    case "answered": {
      const { topic, summary, facts, inferences, assumptions, missing, watchFor, reviewOn, followUps, writtenBy } = answer;
      return (
        <div className="grid min-w-0 gap-6">
          <Conclusion statement={summary} sent={sent} />
          <Statements title={topic === "term" ? "Dari daftar istilah Iuno" : "Fakta dari datamu"} statements={facts} sent={sent} />
          <Statements title="Kesimpulan AI" note="Bisa keliru, walaupun faktanya benar." statements={inferences} sent={sent} />
          <Statements title="Asumsi yang dipakai" statements={assumptions} sent={sent} />
          <Statements title="Yang membuat alasannya tidak berlaku lagi" statements={watchFor} sent={sent} />
          {reviewOn !== null && <p className="m-0 flex items-start gap-3 text-sm leading-relaxed"><Icon name="clock" className="mt-0.5 size-4 shrink-0 text-iuno-blue-soft" />Tinjau lagi paling lambat {formatDate(reviewOn)}.</p>}
          <Gaps gaps={missing} isLatest={isLatest} kinds={kinds} onShare={onShare} />
          {topic === "scenario" && <Button asChild variant="secondary" className="justify-self-start"><Link href={SCENARIOS_PAGE}><Icon name="trend" />Coba skenario lain</Link></Button>}
          {isLatest && followUps.length > 0 && <FollowUps questions={followUps} onSuggest={onSuggest} />}
          <p className="m-0 flex items-start gap-3 text-xs leading-relaxed text-muted-foreground"><Icon name="spark" className="mt-0.5 size-4 shrink-0 text-iuno-blue-soft" /><span className="min-w-0 wrap-anywhere">Kalimatnya ditulis AI dari {writtenBy.provider.name} ({writtenBy.model}) dan angkanya sudah dicocokkan dengan data yang dikirim. Ini bukan ajakan membeli atau menjual.</span></p>
        </div>
      );
    }
  }
}

/** What was not there, each with where to add it. */
function Gaps({ gaps, isLatest, kinds, onShare }: Pick<AnswerProps, "isLatest" | "kinds" | "onShare"> & { gaps: readonly AssistantGap[] }) {
  const id = useId();
  if (gaps.length === 0) return null;
  return (
    <section aria-labelledby={id} className="grid gap-3 rounded-lg border border-warning/30 bg-warning/5 p-4">
      <h3 id={id} className="m-0 text-base font-strong">Data yang kurang</h3>
      <ul className="m-0 grid list-none gap-3 p-0">
        {gaps.map((gap, index) => {
          const { code, dataKind, text } = gap;
          const step = stepFor(gap);
          return (
            <li key={`${index} ${text}`} className="grid min-w-0 justify-items-start gap-0.5 text-sm leading-relaxed">
              <span className="wrap-anywhere">{text}</span>
              {step && <Link href={step.href} className="inline-flex min-h-touch items-center text-iuno-blue-soft underline underline-offset-4">{step.label}</Link>}
              {/* The journal may need a consent first, which the panel asks for. */}
              {isLatest && code === "not_shared" && dataKind !== null && dataKind !== "journal" && (kinds.includes(dataKind)
                ? <span role="status" className="inline-flex min-h-touch items-center gap-2 text-positive"><Icon name="check" className="size-4" />Ikut dipakai di pertanyaan berikutnya</span>
                : <button type="button" className="inline-flex min-h-touch cursor-pointer items-center text-iuno-blue-soft underline underline-offset-4" onClick={() => onShare(dataKind)}>Pakai {DATA_KINDS[dataKind].label.toLowerCase()}</button>)}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function FollowUps({ questions, onSuggest }: { questions: readonly string[]; onSuggest: (question: string) => void }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-3">
      <h3 id={id} className="m-0 text-base font-strong">Pertanyaan lanjutan</h3>
      <Suggestions questions={questions} onSuggest={onSuggest} />
    </section>
  );
}

export const Suggestions = ({ questions, onSuggest }: { questions: readonly string[]; onSuggest: (question: string) => void }) => (
  <ul className="m-0 grid list-none gap-2 p-0">
    {questions.map((question) => <li key={question}><button type="button" className="flex min-h-touch w-full cursor-pointer items-center justify-between gap-3 rounded-md border border-border bg-white/2 px-4 py-2.5 text-left text-sm leading-relaxed transition-colors hover:border-iuno-blue/35" onClick={() => onSuggest(question)}><span className="min-w-0 wrap-anywhere">{question}</span><Icon name="arrow" className="size-4 shrink-0 text-iuno-blue-soft" /></button></li>)}
  </ul>
);
