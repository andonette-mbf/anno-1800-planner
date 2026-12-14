"use client"

import * as React from "react"
import { cn } from "../../lib/utils"
import { ToggleGroup, ToggleGroupItem } from "./toggle-group"

// The on/off and either/or switches (build 142), on shadcn's ToggleGroup.
// One thing Radix does that a switch must not: pressing the live option
// un-presses it and reports "". That is ignored here, so one option is always
// live — and `onPick` still hears a press on the live option, because the
// game switch scrolls to the top either way.
function Segmented<T extends string>({
  value,
  onPick,
  options,
  variant = "segment",
  grow,
  className,
  ...props
}: {
  value: T
  onPick: (v: T) => void
  options: { value: T; label: React.ReactNode; title?: string }[]
  variant?: "segment" | "bar"
  /** Options share the full width equally. */
  grow?: boolean
} & Omit<React.ComponentProps<"div">, "onChange" | "defaultValue" | "dir" | "ref">) {
  return (
    <ToggleGroup
      type="single"
      variant={variant}
      value={value}
      onValueChange={(v) => v && onPick(v as T)}
      className={cn(grow && "flex w-full", className)}
      {...props}
    >
      {options.map((o) => (
        <ToggleGroupItem
          key={o.value}
          value={o.value}
          title={o.title}
          className={cn(grow && "flex-1", o.value === value && "on")}
          onClick={() => o.value === value && onPick(o.value)}
        >
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

export { Segmented }
