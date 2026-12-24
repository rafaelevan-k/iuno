import type { Recommendation } from "@iuno/contracts";
import { Evidence, type Names } from "./evidence";

type ClaimsProps = {
  claims: readonly { text: string; factIds: readonly string[] }[];
  facts: Recommendation["facts"];
  names: Names;
};

/** Every claim with the facts that prove it. */
export function Claims({ claims, facts, names }: ClaimsProps) {
  return (
    <ul className="m-0 grid list-none gap-4 p-0">
      {claims.map(({ text, factIds }) => (
        <li key={text} className="grid min-w-0 gap-1 border-l-2 border-iuno-blue-soft/35 pl-4">
          <p className="m-0 max-w-[70ch] leading-relaxed wrap-anywhere">{text}</p>
          <Evidence facts={facts.filter(({ id }) => factIds.includes(id))} names={names} />
        </li>
      ))}
    </ul>
  );
}
