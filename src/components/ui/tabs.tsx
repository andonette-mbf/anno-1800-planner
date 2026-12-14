"use client"

import * as React from "react"
import { cn } from "../../lib/utils"
import { Tabs as TabsPrimitive } from "radix-ui"

import { toggleVariants } from "./toggle"

// shadcn's Tabs with the app's two tab rows (build 142):
//   pills  — the main view switch under the top bar: chips, the live one lit
//   folder — the calculator's result tabs: the live tab joins the card below
const TabsLook = React.createContext<"pills" | "folder">("pills")

function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={className} {...props} />
}

function TabsList({
  className,
  variant = "pills",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & { variant?: "pills" | "folder" }) {
  return (
    <TabsLook.Provider value={variant}>
      <TabsPrimitive.List
        data-slot="tabs-list"
        data-variant={variant}
        className={cn("flex flex-wrap", variant === "pills" ? "gap-2" : "gap-1", className)}
        {...props}
      />
    </TabsLook.Provider>
  )
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  const look = React.useContext(TabsLook)
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        look === "pills"
          ? cn(toggleVariants({ variant: "chip" }), "px-3.5 py-[7px] text-[13px]")
          : "cursor-pointer rounded-t-(--rs) border border-transparent px-[13px] py-2 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=active]:border-(color:--line) data-[state=active]:border-b-card data-[state=active]:bg-card data-[state=active]:text-foreground",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
