"use client";

import { Menubar as Menu } from "radix-ui";
import type { ComponentProps } from "react";
import { Button } from "./button";
import { Fa, faChevronDown } from "../../lib/fa";

// Same Radix primitives and theme as the shadcn select. Portal the list so
// sticky headers, narrow toolbars and scrolling panels can't clip menu items.
export const Menubar = Menu.Root;
export const MenubarMenu = Menu.Menu;
export const MenubarGroup = Menu.Group;

export function MenubarTrigger({current,children}:{current:boolean; children:React.ReactNode}) {
  return <Menu.Trigger asChild>
    <Button variant="nav" aria-current={current ? "page" : undefined}
      className="group min-w-0 px-2 data-[state=open]:bg-muted data-[state=open]:text-foreground">
      {children}
      <Fa icon={faChevronDown} className="text-[10px] transition-transform group-data-[state=open]:rotate-180"/>
    </Button>
  </Menu.Trigger>;
}

export function MenubarContent(props: ComponentProps<typeof Menu.Content>) {
  return <Menu.Portal>
    <Menu.Content align="start" sideOffset={4} collisionPadding={8}
      className="z-50 max-h-[min(70dvh,var(--radix-menubar-content-available-height))] w-[min(19rem,calc(100vw-16px))] overflow-y-auto overscroll-contain rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg outline-none"
      {...props}/>
  </Menu.Portal>;
}

export function MenubarLabel({children}:{children:React.ReactNode}) {
  return <Menu.Label className="px-3 pb-1 pt-2 text-xs font-semibold text-muted-foreground wrap-anywhere">{children}</Menu.Label>;
}

export function MenubarItem(props: ComponentProps<typeof Menu.Item>) {
  return <Menu.Item className="flex min-h-9 cursor-pointer items-center rounded-sm px-3 py-2 text-sm wrap-anywhere outline-none select-none data-[highlighted]:bg-foreground data-[highlighted]:text-background" {...props}/>;
}

export function MenubarSeparator() {
  return <Menu.Separator className="mx-1 my-1 h-px bg-border"/>;
}
