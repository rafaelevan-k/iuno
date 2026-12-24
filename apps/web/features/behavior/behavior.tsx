"use client";

import { useSearchParams } from "next/navigation";
import { useRef } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Journal } from "@/features/journal/journal";
import { ReviewsTab } from "@/features/reviews/reviews-tab";
import { changeAddress } from "@/lib/change-address";
import { useDecisionQuality } from "@/lib/queries/reviews";
import { BEHAVIOR_TABS, type BehaviorTab } from "@/lib/behavior-address";
import { SignalsTab } from "./signals-tab";

const isTab = (value: string | null): value is BehaviorTab => value !== null && Object.hasOwn(BEHAVIOR_TABS, value);

export default function Behavior() {
  const named = useSearchParams().get("tab");
  const tab: BehaviorTab = isTab(named) ? named : "journal";
  const due = useDecisionQuality().data?.due ?? 0;
  const reviewsTab = useRef<HTMLButtonElement>(null);
  const openTab = (next: string) => changeAddress((url) => url.searchParams.set("tab", next));

  return (
    <div className="grid gap-8">
      <header className="grid gap-3">
        <h1 className="m-0 font-display text-[clamp(32px,4vw,48px)] leading-tight font-normal tracking-display">Jurnal & perilaku</h1>
        <p className="m-0 max-w-[650px] leading-relaxed text-muted-foreground">Catat alasanmu, lihat pola di keputusanmu, lalu tengok lagi bagaimana keputusan itu dibuat.</p>
      </header>
      <Tabs value={tab} onValueChange={openTab} className="gap-6">
        <TabsList aria-label="Bagian jurnal dan perilaku">
          <TabsTrigger value="journal">{BEHAVIOR_TABS.journal}</TabsTrigger>
          <TabsTrigger value="patterns">{BEHAVIOR_TABS.patterns}</TabsTrigger>
          <TabsTrigger value="reviews" ref={reviewsTab}>
            {BEHAVIOR_TABS.reviews}
            {due > 0 && <><span aria-hidden="true" className="ml-2 inline-grid h-5 min-w-5 place-items-center rounded-pill bg-iuno-blue/30 px-1.5 text-xs">{due}</span><span className="sr-only">, {due} sudah waktunya</span></>}
          </TabsTrigger>
        </TabsList>
        {/* The button that asks for the reviews is gone with its tab. */}
        <TabsContent value="journal"><Journal onShowReviews={() => { openTab("reviews"); reviewsTab.current?.focus(); }} /></TabsContent>
        <TabsContent value="patterns"><SignalsTab /></TabsContent>
        <TabsContent value="reviews"><ReviewsTab /></TabsContent>
      </Tabs>
    </div>
  );
}
