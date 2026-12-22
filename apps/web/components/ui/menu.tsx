"use client";

import { DropdownMenu as MenuPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

const Menu = MenuPrimitive.Root;
const MenuTrigger = MenuPrimitive.Trigger;

function MenuContent({ className, sideOffset = 8, ...props }: React.ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content data-slot="menu-content" sideOffset={sideOffset} className={cn("z-110 grid min-w-(--radix-dropdown-menu-trigger-width) gap-1 rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-toast outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0", className)} {...props} />
    </MenuPrimitive.Portal>
  );
}

function MenuItem({ className, ...props }: React.ComponentProps<typeof MenuPrimitive.Item>) {
  return <MenuPrimitive.Item data-slot="menu-item" className={cn("flex min-h-touch cursor-pointer items-center gap-3 rounded-md px-3 text-sm text-muted-foreground outline-none select-none data-disabled:opacity-55 data-highlighted:bg-accent data-highlighted:text-foreground [&_svg]:size-4 [&_svg]:shrink-0", className)} {...props} />;
}

function MenuSeparator({ className, ...props }: React.ComponentProps<typeof MenuPrimitive.Separator>) {
  return <MenuPrimitive.Separator data-slot="menu-separator" className={cn("mx-2 h-px bg-border", className)} {...props} />;
}

export { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger };
