"use client";

/* One dropdown for the whole app — since build 140 a thin adapter over
 * shadcn's Select (./select.tsx, Radix underneath).
 *
 * Build 65 hand-rolled the list, its positioning, its keyboard handling and
 * its CSS; a later palette pass then left the row under the cursor white on
 * cream. Radix now owns behaviour and shadcn owns the look, themed through
 * the tokens in app/tailwind.css. What stays here is the <select>-shaped
 * contract the ~30 call sites were written against:
 *
 *  - controlled `value` / `onChange(value)`, options flat or grouped;
 *  - "" is a legal value (Radix forbids it on an item, so it is encoded);
 *  - a menu parked on "" forever (the ＋Add menus) fires on EVERY pick, and
 *    re-picking the selected row fires too, as a native <select> does;
 *  - a disabled option is a readable note: inert, never the button's label.
 *
 * The dd* class names carry no styling any more — they are the hooks the
 * jsdom tests find the parts by.
 */

import { useMemo, useRef, useState } from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "./select";
import { cn } from "../../lib/utils";

export type DropOption = {
  value: string;
  label: string;
  /** Tooltip, and the second line when the menu opts into `hints`. */
  title?: string;
  /** Renders as a non-selectable note — the growth menu's "no residents" rows. */
  disabled?: boolean;
};

/** `color` tints the heading (and a dot before it) — the specialist levels. */
export type DropGroup = { group: string; options: DropOption[]; color?: string };

export type DropItem = DropOption | DropGroup;

function isGroup(i: DropItem): i is DropGroup {
  return (i as DropGroup).options !== undefined;
}

/** Radix rejects an empty-string item value; "" is ordinary here. */
const EMPTY = "__dd_empty__";
const enc = (v: string) => (v === "" ? EMPTY : v);
const dec = (v: string) => (v === EMPTY ? "" : v);

export function Dropdown({
  value,
  onChange,
  options,
  className,
  ariaLabel,
  title,
  placeholder,
  hints = false,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  options: DropItem[];
  className?: string;
  ariaLabel: string;
  title?: string;
  /**
   * Button label when nothing matches `value`. The ＋Add menus live on an
   * empty value forever, so their prompt belongs here rather than as an
   * option — listing it would show it ticked as if it were a choice.
   */
  placeholder?: string;
  /** Show each option's `title` as a second line (long, explanatory menus). */
  hints?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // A mouse pick lands on pointerup, a touch or synthetic one on click; this
  // stops the pair counting twice if the row outlives the pointerup.
  const viaPointer = useRef(false);

  // Disabled rows are skipped: the growth menu's "no residents" notes also
  // carry an empty value, and one of those would otherwise become the
  // button's label for every menu sitting on "".
  const current = useMemo(() => {
    for (const item of options)
      for (const o of isGroup(item) ? item.options : [item])
        if (!o.disabled && o.value === value) return o;
    return null;
  }, [options, value]);

  let n = 0;
  const item = (o: DropOption) => {
    const i = n++;
    const picked = !o.disabled && o === current;
    // Radix only reports a CHANGE; the selected row reports itself.
    const again = picked ? () => onChange(o.value) : undefined;
    return (
      <SelectItem
        key={i}
        // Notes may share a value (usually ""), so each gets its own.
        value={o.disabled ? `__dd_note_${i}__` : enc(o.value)}
        textValue={o.label}
        disabled={o.disabled}
        title={hints ? undefined : o.title}
        onPointerUp={
          again &&
          ((e) => {
            if (e.pointerType !== "mouse") return;
            viaPointer.current = true;
            again();
          })
        }
        onClick={
          again &&
          (() => {
            if (!viaPointer.current) again();
            viaPointer.current = false;
          })
        }
        onKeyDown={again && ((e) => (e.key === "Enter" || e.key === " ") && again())}
        className={cn(
          "ddopt items-start",
          // A note is there to be read: shadcn's half-opacity would fade it.
          o.disabled && "text-xs italic text-muted-foreground data-[disabled]:opacity-100"
        )}
      >
        {hints && o.title ? (
          <span className="flex flex-col gap-0.5">
            <span>{o.label}</span>
            <span className="text-xs text-muted-foreground">{o.title}</span>
          </span>
        ) : (
          o.label
        )}
      </SelectItem>
    );
  };

  return (
    <Select
      value={current ? enc(current.value) : ""}
      onValueChange={(v) => onChange(dec(v))}
      open={open}
      onOpenChange={setOpen}
      disabled={disabled}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        title={title}
        className={cn(
          "ddbtn w-full min-w-0 cursor-pointer bg-background text-[length:inherit] leading-[inherit] text-foreground data-[size=default]:h-auto *:data-[slot=select-value]:min-w-0",
          open && "open",
          className
        )}
      >
        <SelectValue placeholder={placeholder ?? "…"}>
          {current && <span className="ddval truncate">{current.label}</span>}
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        position="popper"
        align="start"
        aria-label={ariaLabel}
        className="ddpop z-[200] max-h-[min(20rem,var(--radix-select-content-available-height))] max-w-[min(26rem,calc(100vw-16px))] min-w-[220px] border-border"
      >
        {/* Rows are drawn only while the menu is open. Radix draws a CLOSED
            menu's rows too (to find the label, which we pass ourselves), and
            every row re-renders as its siblings register — on the Tasks page
            that was ~7,000 hidden row renders per visit, most of its time. */}
        {open && options.map((it, g) =>
          isGroup(it) ? (
            <SelectGroup key={`g${g}`}>
              <SelectLabel
                className="ddgrp font-semibold tracking-wide uppercase"
                style={it.color ? { color: it.color } : undefined}
              >
                {it.color && (
                  <span
                    aria-hidden
                    className="mr-1.5 inline-block size-2 rounded-full align-middle"
                    style={{ background: it.color }}
                  />
                )}
                {it.group}
              </SelectLabel>
              {it.options.map(item)}
            </SelectGroup>
          ) : (
            item(it)
          )
        )}
      </SelectContent>
    </Select>
  );
}

export default Dropdown;
