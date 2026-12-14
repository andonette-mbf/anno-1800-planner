"use client"

import * as React from "react"
import { cn } from "../../lib/utils"
import { Button } from "./button"
import { Toggle, toggleVariants } from "./toggle"

// Every chip in the app (build 142), on shadcn's Toggle. Three shapes share
// one face:
//   on={bool}  — a real on/off chip: shadcn Toggle, so it carries aria-pressed
//   lit        — a chip that is an ACTION but wears the lit face (a running
//                timer you press to cancel). A Button, because "pressed" would
//                be a lie about it.
//   as="span"  — a chip that only frames things (a counter with its own − ＋,
//                a cargo tag). Not pressable itself.
// The `chip` and `on` class names stay on the element: the legacy sheet's size
// modifiers (.schip, .cuitem.on, the phone-sized touch targets) and the UI
// tests both key off them.
type ChipProps = {
  on?: boolean
  lit?: boolean
  as?: "span"
} & Omit<React.ComponentProps<"button">, "ref">

function Chip({ on, lit, as, className, ...props }: ChipProps) {
  const shown = !!(on ?? lit)
  const cls = cn("chip", shown && "on", className)
  if (as === "span")
    return (
      <span
        data-slot="chip"
        data-state={shown ? "on" : "off"}
        className={cn(toggleVariants({ variant: "chip" }), "cursor-auto", cls)}
        {...(props as React.ComponentProps<"span">)}
      />
    )
  if (on !== undefined) return <Toggle pressed={on} className={cls} {...props} />
  return (
    <Button
      data-state={shown ? "on" : "off"}
      className={cn(toggleVariants({ variant: "chip" }), cls)}
      {...props}
    />
  )
}

export { Chip }
