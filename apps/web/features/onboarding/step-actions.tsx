import { Button } from "@/components/ui/button";

type StepActionsProps = {
  /** Shown next to the buttons, where the user is looking after pressing one. */
  error?: string | null;
  pending: boolean;
  onBack?: (() => void) | undefined;
  /** The button that moves on, and other ways out. */
  children?: React.ReactNode;
};

export function StepActions({ error = null, pending, onBack, children }: StepActionsProps) {
  return (
    <div className="grid gap-4 border-t border-border pt-6">
      {error !== null && <p role="alert" className="m-0 rounded-md border border-negative/30 bg-negative/5 px-4 py-3 text-sm leading-relaxed">{error}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        {onBack && <Button variant="outline" className="mr-auto" disabled={pending} onClick={onBack}>Kembali</Button>}
        {children}
      </div>
    </div>
  );
}
