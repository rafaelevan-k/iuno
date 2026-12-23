"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { changeAddress } from "@/lib/change-address";
import { useWatchlist } from "@/lib/queries/watchlist";
import { CatalogTab } from "./catalog-tab";
import { ExploreDialog, type OpenedForm } from "./explore-dialog";
import { WatchlistTab } from "./watchlist-tab";

const ADD_BUTTON = "add-instrument";

export default function Explore() {
  const tab = useSearchParams().get("tab") === "watchlist" ? "watchlist" : "catalog";
  const [opened, setOpened] = useState<OpenedForm | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const waiting = useWatchlist().data?.filter(({ alerts }) => alerts.length > 0).length ?? 0;
  const add = () => setOpened({ kind: "instrument", instrument: null, from: ADD_BUTTON });
  const openTab = (next: string) => changeAddress((url) => { if (next === "watchlist") url.searchParams.set("tab", next); else url.searchParams.delete("tab"); });

  return (
    <div className="grid gap-8">
      <header className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-end md:gap-8">
        <div className="grid gap-3">
          <p className="m-0 flex items-center gap-2 font-mono text-xs font-semibold tracking-eyebrow text-iuno-blue-soft uppercase"><Icon name="compass" className="size-4" />Katalog</p>
          <h1 ref={heading} tabIndex={-1} className="m-0 font-display text-[clamp(36px,4vw,50px)] leading-tight font-normal tracking-display outline-none">Jelajahi instrumen</h1>
          <p className="m-0 max-w-[650px] text-sm leading-relaxed text-muted-foreground">Reksa dana, obligasi, dan saham yang kamu catat, beserta dari mana datanya dan seberapa baru. Daftar ini bukan rekomendasi untuk membeli.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="secondary"><Link href="/explore/import"><Icon name="upload" />Impor harga</Link></Button>
          <Button id={ADD_BUTTON} onClick={add}><Icon name="plus" />Tambah instrumen</Button>
        </div>
      </header>

      <Tabs value={tab} onValueChange={openTab} className="gap-6">
        <TabsList aria-label="Bagian Jelajahi">
          <TabsTrigger value="catalog">Katalog</TabsTrigger>
          <TabsTrigger value="watchlist">Watchlist{waiting > 0 && <>{" "}<Badge variant="warning" className="ml-1 px-2 py-0.5">{waiting} <span className="sr-only">perlu perhatian</span></Badge></>}</TabsTrigger>
        </TabsList>
        <TabsContent value="catalog"><CatalogTab onOpen={setOpened} onAdd={add} /></TabsContent>
        <TabsContent value="watchlist"><WatchlistTab onOpen={setOpened} onOpenCatalog={() => { openTab("catalog"); heading.current?.focus(); }} /></TabsContent>
      </Tabs>

      <ExploreDialog opened={opened} onClose={() => setOpened(null)} returnFocus={(from) => (document.getElementById(from) ?? heading.current)?.focus()} />
    </div>
  );
}
