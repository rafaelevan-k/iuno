import type { Recommendation } from "@iuno/contracts";
import { Icon } from "@/components/icons";
import { AI_FAILURE_REASONS } from "@/lib/ai-reasons";

/** Says who wrote the sentences on this page, so nobody takes the words of a model for a calculation. */
export function ExplanationNote({ explanation }: Pick<Recommendation, "explanation">) {
  const isByAi = explanation.writtenBy === "ai";
  return (
    <p className="m-0 flex max-w-[720px] items-start gap-3 text-sm leading-relaxed text-muted-foreground">
      <Icon name={isByAi ? "spark" : "info"} className="mt-0.5 size-4 shrink-0 text-iuno-blue-soft" />
      <span>{isByAi
        ? `Kalimatnya ditulis AI dari ${explanation.provider.name} dan sudah dicocokkan dengan datamu. Hasil, nominal, dan jumlah unitnya dihitung Iuno.`
        : `Penjelasannya memakai kalimat baku Iuno, karena ${AI_FAILURE_REASONS[explanation.reason]}. Hasil hitungannya tetap sama.`}</span>
    </p>
  );
}
