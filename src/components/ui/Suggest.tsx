"use client";

/* One search list for the whole app (build 141): a text box with a list of
 * suggestions under it, built from shadcn's Input, Popover and Command.
 *
 * It replaces two things. The calculator's goods picker was a hand-built
 * popup (`.pop`/`.opt`); and eleven boxes leaned on <datalist>, whose list is
 * drawn by the browser — OS colours, OS font, and no say over either. Both
 * are this now, so every list in the app is one object in one palette.
 *
 * It stays a drop-in for <input list>: every input prop passes through to a
 * real <input>, controlled or not, and a pick writes the value and fires a
 * genuine `input` event — exactly what a datalist pick does — so the caller's
 * onChange / onBlur wiring never learns the difference.
 *
 * Two modes, because the two jobs differ on what Enter means:
 *  - free text (default): the list only SUGGESTS. Enter belongs to the caller
 *    ("Enter to add") unless you have arrowed onto a row; then it takes the
 *    row, as a datalist does.
 *  - `strict`: the list IS the choice (the goods picker). The first row is
 *    lit from the start and Enter takes it.
 */

import { useId, useMemo, useRef, useState } from "react";
import { Command, CommandEmpty, CommandItem, CommandList } from "./command";
import { Input } from "./input";
import { Popover, PopoverAnchor, PopoverContent } from "./popover";
import { cn } from "../../lib/utils";

export type SuggestOption = {
  /** What a pick writes into the box (or hands to `onPick`). */
  value: string;
  /** Second line, and searched too — type what an item DOES to find it. */
  hint?: string;
  /** Custom row, when a name and a hint aren't enough. */
  node?: React.ReactNode;
};

const CAP = 60; // rows drawn at once; the items pack alone is 1,063 long

type InputProps = Omit<React.ComponentProps<"input">, "list">;

export function Suggest({
  options,
  strict = false,
  filter = true,
  onPick,
  empty,
  popClassName,
  ...input
}: InputProps & {
  options: (string | SuggestOption)[];
  strict?: boolean;
  /** false = the caller already filtered `options` against the text. */
  filter?: boolean;
  /** Take the pick instead of having it written into the box. */
  onPick?: (value: string) => void;
  /** Shown when nothing matches; without it an empty list just closes. */
  empty?: string;
  popClassName?: string;
}) {
  const ref = useRef<HTMLInputElement | null>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(String(input.defaultValue ?? ""));
  // -1 = nothing lit: Enter is the caller's.
  const [lit, setLit] = useState(strict ? 0 : -1);
  // cmdk lights its first row by itself; only a real pointer may move ours.
  const pointing = useRef(false);
  // A pick fires an input event of its own; that one must not reopen the list.
  const picking = useRef(false);

  const text = typeof input.value === "string" ? input.value : typed;

  const rows = useMemo(() => {
    const all = options.map((o) => (typeof o === "string" ? { value: o } : o));
    if (!filter) return all.slice(0, CAP);
    const q = text.trim().toLowerCase();
    const out: SuggestOption[] = [];
    for (const o of all) {
      const v = o.value.toLowerCase();
      // A strict picker must accept an exact name on Enter (Steel vs
      // Steel Beams). Free text already contains the user's choice.
      if (v.trim() === q) {
        if (strict) out.unshift(o);
        continue;
      }
      if (!q || v.includes(q) || o.hint?.toLowerCase().includes(q)) out.push(o);
      if (out.length >= CAP) break;
    }
    return out;
  }, [options, filter, text, strict]);

  const shown = open && (rows.length > 0 || !!empty);
  const reset = () => setLit(strict ? 0 : -1);

  const pick = (o: SuggestOption) => {
    setOpen(false);
    reset();
    if (onPick) return onPick(o.value);
    const el = ref.current;
    if (!el) return;
    // The native setter, then a real event: React hears it as typing.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, o.value);
    picking.current = true;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    picking.current = false;
  };

  return (
    <Popover open={shown} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <Input
          autoComplete="off"
          role="combobox"
          aria-expanded={shown}
          aria-autocomplete="list"
          aria-controls={listId}
          {...input}
          // shadcn's fixed height would swell the small boxes; padding sizes them.
          className={cn("h-auto", input.className)}
          ref={ref}
          onFocus={(e) => {
            input.onFocus?.(e);
            setOpen(true);
          }}
          onClick={(e) => {
            input.onClick?.(e);
            setOpen(true);
          }}
          onChange={(e) => {
            input.onChange?.(e);
            setTyped(e.target.value);
            pointing.current = false;
            reset();
            setOpen(!picking.current);
          }}
          onBlur={(e) => {
            input.onBlur?.(e);
            setOpen(false);
          }}
          onKeyDown={(e) => {
            if (shown && rows.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              pointing.current = false;
              const d = e.key === "ArrowDown" ? 1 : -1;
              setLit((i) => (i < 0 ? (d > 0 ? 0 : rows.length - 1) : (i + d + rows.length) % rows.length));
              return;
            }
            if (shown && e.key === "Escape") {
              e.preventDefault();
              setOpen(false);
              reset();
              return;
            }
            if (shown && e.key === "Enter" && rows[lit]) {
              e.preventDefault();
              pick(rows[lit]);
              return;
            }
            input.onKeyDown?.(e);
            if (e.key === "Enter" || e.key === "Tab") setOpen(false);
          }}
        />
      </PopoverAnchor>
      <PopoverContent
        id={listId}
        align="start"
        // The box keeps the focus; the list is only ever pointed at.
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          if (e.target === ref.current) e.preventDefault();
        }}
        // A press on a row must not blur the box before the click lands.
        onMouseDown={(e) => e.preventDefault()}
        className={cn(
          "sugpop z-[200] w-(--radix-popover-trigger-width) max-w-[calc(100vw-16px)] min-w-[240px] border-border p-0",
          popClassName
        )}
      >
        <Command
          shouldFilter={false}
          value={lit >= 0 ? String(lit) : ""}
          onValueChange={(v) => pointing.current && setLit(v === "" ? -1 : Number(v))}
        >
          <CommandList
            className="p-1"
            onPointerMove={() => {
              pointing.current = true;
            }}
          >
            {empty && <CommandEmpty>{empty}</CommandEmpty>}
            {rows.map((o, i) => (
              <CommandItem
                key={`${i}:${o.value}`}
                value={String(i)}
                data-value-text={o.value}
                onSelect={() => pick(o)}
                className={cn("sugopt cursor-pointer", lit !== i && "data-[selected=true]:bg-transparent")}
              >
                {o.node ?? (
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span>{o.value}</span>
                    {o.hint && <span className="text-xs text-muted-foreground">{o.hint}</span>}
                  </span>
                )}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export default Suggest;
