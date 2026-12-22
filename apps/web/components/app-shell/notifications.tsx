"use client";

import { Icon } from "@/components/icons";
import { EmptyState } from "@/components/states/page-states";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** Nothing creates notifications yet, so there is no unread mark either. FE34 fills this panel. */
export function Notifications() {
  return (
    <Popover>
      <PopoverTrigger aria-label="Notifikasi"><Icon name="bell" /></PopoverTrigger>
      <PopoverContent aria-label="Notifikasi">
        <EmptyState as="h2" icon="bell" title="Belum ada notifikasi" description="Pengingat belum tersedia di versi ini. Nanti muncul di sini." />
      </PopoverContent>
    </Popover>
  );
}
