"use client";

import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { primaryNavigation, secondaryNavigation } from "@/lib/navigation";
import { useInstruments } from "@/lib/queries/instruments";

const itemStyle = "flex min-h-touch cursor-pointer items-center gap-3 rounded-md px-3 text-sm text-muted-foreground data-[selected=true]:bg-accent data-[selected=true]:text-foreground [&_svg]:size-4 [&_svg]:shrink-0";
const groupStyle = "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground";

/** `children` is the button that opens it; Ctrl+K and ⌘K do too. */
export function CommandPalette({ children }: { children: React.ReactElement }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      // Another open dialog, such as a half-filled transaction, stays in front.
      setOpen((shown) => shown ? false : document.querySelector("dialog[open], [role='dialog']") === null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="top-[calc(12dvh+env(safe-area-inset-top))] translate-y-0 gap-0 p-2">
        <DialogTitle className="sr-only">Cari</DialogTitle>
        <DialogDescription className="sr-only">Ketik nama halaman atau instrumen, pilih dengan panah, lalu tekan Enter.</DialogDescription>
        <Palette onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Palette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const instruments = useInstruments();

  const item = (value: string, href: string, icon: IconName, label: string, detail?: string) => (
    // `value` has to be unique; the words in `keywords` are searched as well.
    <Command.Item key={value} value={value} keywords={[label, detail ?? ""]} className={itemStyle} onSelect={() => { onClose(); router.push(href); }}>
      <Icon name={icon} /><span className="min-w-0 truncate">{label}</span>{detail && <small className="ml-auto shrink-0 text-xs">{detail}</small>}
    </Command.Item>
  );

  return (
    <Command label="Cari halaman atau instrumen" loop>
      <Command.Input autoFocus placeholder="Cari halaman atau instrumen…" className="min-h-13 w-full border-0 border-b border-border bg-transparent px-3 pr-14 text-base text-foreground outline-none placeholder:text-muted-foreground" />
      <Command.List label="Hasil pencarian" className="max-h-[min(420px,60dvh)] overflow-y-auto pb-1">
        <Command.Empty className="px-3 py-8 text-center text-sm text-muted-foreground">Tidak ada halaman atau instrumen yang cocok.</Command.Empty>
        <Command.Group heading="Halaman" className={groupStyle}>
          {[...primaryNavigation, ...secondaryNavigation].map(({ href, icon, label }) => item(href, href, icon, label))}
        </Command.Group>
        <Command.Group heading="Tindakan" className={groupStyle}>
          {item("catat-transaksi", "/portfolio?add=transaction", "plus", "Catat transaksi")}
        </Command.Group>
        {instruments.data && instruments.data.length > 0 && (
          <Command.Group heading="Instrumen" className={groupStyle}>
            {instruments.data.map(({ id, name, symbol }) => item(id, `/explore/${id}`, "compass", name, symbol ?? undefined))}
          </Command.Group>
        )}
      </Command.List>
      {instruments.isPending && <p role="status" className="m-0 px-3 py-2 text-xs text-muted-foreground">Memuat instrumen…</p>}
      {instruments.isError && !instruments.data && <p role="status" className="m-0 px-3 py-2 text-xs text-muted-foreground">Instrumen belum dapat dimuat. Halaman tetap bisa dicari.</p>}
    </Command>
  );
}
