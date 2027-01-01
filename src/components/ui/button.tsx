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
        nav: "inline-flex items-center justify-center gap-1.5 border-b-[3px] border-transparent px-1 py-2 text-[13px] font-semibold text-muted-foreground hover:border-neutral-400 aria-[current=page]:border-foreground aria-[current=page]:text-foreground",
        primary: "rounded-(--rs) shadow-[inset_0_0_0_1px_var(--gold2),inset_0_0_0_2px_var(--brass)] bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-85",
        outline:
          "inline-flex items-center justify-center rounded-(--rs) border border-(color:--edge) bg-background px-3 py-[7px] text-[13px] font-medium text-foreground hover:bg-accent disabled:opacity-40 disabled:hover:bg-background",
        ghost:
          "inline-flex items-center rounded-(--rs) px-1.5 py-1 text-[14px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent",
        dashed:
          "rounded-(--rs) border border-dashed border-(color:--dim) px-2.5 py-1.5 text-[13px] text-foreground hover:border-solid hover:bg-accent",
        // Build 190: the − and ＋ of a counter. A square you can see and hit,
        // with a Font Awesome glyph — the bare "−" character was a hairline.
        step:
          "inline-flex size-6 shrink-0 items-center justify-center rounded-(--rs) border border-(color:--edge) bg-background text-[11px] text-foreground hover:bg-accent disabled:opacity-30 disabled:hover:bg-background",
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
