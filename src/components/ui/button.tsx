import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../../lib/utils"
import { Slot } from "radix-ui"

// shadcn's Button, with the variants retuned to the four faces this app's
// buttons already had (build 142) rather than shadcn's stock set:
//   bare    — no face at all: a row, a heading or a glyph that happens to be
//             pressable. The legacy size class the call site passes shapes it.
//   outline — the bordered text button (was .linkbtn)
//   ghost   — the small glyph button: ✕ ↑ ↓ ⏳ (was .plx)
//   dashed  — a preset you can load (was .pbtn)
// Type size is set per variant; family, weight and line-height inherit.
const buttonVariants = cva(
  "cursor-pointer outline-none transition-[color,box-shadow] focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default",
  {
    variants: {
      variant: {
        bare: "",
        outline:
          "rounded-(--rs) border border-(color:--line) px-[11px] py-[7px] text-[12px] text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground",
        ghost:
          "rounded-(--rs) px-1 py-0.5 text-[14px] text-(--dim) hover:text-destructive",
        dashed:
          "rounded-(--rs) border border-dashed border-(color:--line) px-2.5 py-1.5 text-[12px] text-muted-foreground hover:border-solid hover:text-foreground",
      },
    },
    defaultVariants: {
      variant: "bare",
    },
  }
)

function Button({
  className,
  variant = "bare",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      className={cn(buttonVariants({ variant, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
