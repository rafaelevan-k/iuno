export type ChartLine<Key extends string = string> = {
  /** The number in each point that places this line. */
  key: Key;
  label: string;
  color: string;
  /** An SVG dash pattern, so that lines differ by more than color. */
  dash?: string;
  dots?: boolean;
};

/** Names the lines with a sample of each. One line needs no legend: the heading names it. */
export function ChartLegend({ lines }: { lines: readonly ChartLine[] }) {
  return (
    <ul aria-label="Keterangan garis" className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-xs text-muted-foreground">
      {lines.map(({ key, label, color, dash }) => (
        <li key={key} className="flex items-center gap-2">
          <svg aria-hidden="true" viewBox="0 0 28 10" className="h-2.5 w-7 shrink-0"><path d="M0 5H28" stroke={color} strokeWidth="2" strokeDasharray={dash} /></svg>
          {label}
        </li>
      ))}
    </ul>
  );
}
