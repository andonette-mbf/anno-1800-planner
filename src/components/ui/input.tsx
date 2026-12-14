import * as React from "react"
import { cn } from "../../lib/utils"

// shadcn's Input. Height comes from padding rather than shadcn's fixed h-9,
// and the type size inherits: boxes here sit inside rows of very different
// sizes (a ship row, a 10px chip form), and each row's own class sizes them.
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "w-full min-w-0 rounded-(--rs) border border-input bg-background px-[11px] py-[9px] text-foreground transition-[color,box-shadow] outline-none selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20",
        className
      )}
      {...props}
    />
  )
}

export { Input }
