"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../../lib/utils"
import { Toggle as TogglePrimitive } from "radix-ui"

// shadcn's Toggle, retuned (build 142) to the three pressable faces the app
// had: the chip, a segment of a light on/off switch, and a segment of the
// game switch on the black top bar. "On" is Radix's data-state, so the same
// classes light a chip whether it is a Toggle, a ToggleGroup item or a tab.
const toggleVariants = cva(
  "cursor-pointer outline-none transition-[color,box-shadow] select-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50",
  {
    variants: {
      variant: {
        chip: "rounded-(--rs) border border-(color:--line) bg-secondary px-2.5 py-[5px] text-[12px] whitespace-nowrap text-secondary-foreground hover:text-foreground data-[state=on]:border-transparent data-[state=on]:bg-primary data-[state=on]:font-bold data-[state=on]:text-primary-foreground data-[state=active]:border-transparent data-[state=active]:bg-primary data-[state=active]:font-bold data-[state=active]:text-primary-foreground",
        segment:
          "bg-background px-2.5 py-1.5 text-[12px] text-muted-foreground hover:text-foreground data-[state=on]:bg-primary data-[state=on]:font-bold data-[state=on]:text-primary-foreground",
        bar: "border-[#4a4a4a] px-3 py-[7px] text-[13px] leading-none whitespace-nowrap text-[#cfcfcf] not-first:border-l hover:bg-[#242424] hover:text-white data-[state=on]:bg-white data-[state=on]:font-bold data-[state=on]:text-(--bar)",
      },
    },
    defaultVariants: {
      variant: "chip",
    },
  }
)

function Toggle({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof TogglePrimitive.Root> &
  VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive.Root
      data-slot="toggle"
      className={cn(toggleVariants({ variant, className }))}
      {...props}
    />
  )
}

export { Toggle, toggleVariants }
