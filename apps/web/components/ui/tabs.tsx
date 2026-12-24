"use client";

import { Tabs as TabsPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn("grid min-w-0 grid-cols-1 gap-6", className)} {...props} />;
}

function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List data-slot="tabs-list" className={cn("slide-mark -mx-1 flex max-w-full gap-1 overflow-x-auto px-1 [scrollbar-width:none]", className)} {...props} />;
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return <TabsPrimitive.Trigger data-slot="tabs-trigger" className={cn("min-h-touch cursor-pointer rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground xs:px-4 transition-colors duration-(--duration-base) hover:text-foreground focus-visible:-outline-offset-3 disabled:cursor-not-allowed disabled:opacity-55 data-[state=active]:bg-crater data-[state=active]:font-strong data-[state=active]:text-foreground", className)} {...props} />;
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content data-slot="tabs-content" className={className} {...props} />;
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
