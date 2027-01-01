"use client";
import { useActionDialog } from "./ui/ActionDialog";

import { useState } from "react";
import {
  CULTURE_EMOJI, nearlyDone, type BuildingProgress, type CultureItem, type SetProgress,
} from "@/lib/culture";
import { useCompanion } from "@/lib/store";
import { Chip } from "./ui/Chip";
import { Button } from "./ui/button";

export const stages = ["All", "In progress", "One away", "Complete", "Displayed"] as const;
export type Stage = typeof stages[number];

export function collections(p: BuildingProgress, stage: Stage, term: string) {
  const displayed = new Set([...p.loose, ...p.sets.flatMap(s =>
    s.set.items.filter(i => !s.missing.includes(i)))]);
  const matches = (i: CultureItem) => [i.n, i.r, i.dlc].some(v => v?.toLowerCase().includes(term));
  const near = nearlyDone(p);
  const sets = p.sets.flatMap(s => {
    const all = [s.set.label, s.set.effect, s.set.dlc].some(v => v?.toLowerCase().includes(term));
    const items = all ? s.set.items : s.set.items.filter(matches);
    return items.length ? [{ progress: s, items }] : [];
  });
  const standalone = p.b.loose.filter(matches);
  const pieces = [...standalone, ...sets.flatMap(s => s.items)];
  const counts: Record<Stage, number> = {
    All: pieces.length,
    "In progress": sets.filter(s => s.progress.have && !s.progress.done).length,
    "One away": sets.filter(s => near.includes(s.progress)).length,
    Complete: sets.filter(s => s.progress.done).length,
    Displayed: pieces.filter(i => displayed.has(i)).length,
  };
  const rows = sets.flatMap(({ progress, items }) => {
    if (stage === "In progress" && (!progress.have || progress.done)) return [];
    if (stage === "Complete" && !progress.done) return [];
    if (stage === "One away" && !near.includes(progress)) return [];
    const visible = stage === "Displayed" ? items.filter(i => displayed.has(i)) : items;
    return visible.length ? [{ progress, items: visible }] : [];
  });
  if (stage === "One away") rows.sort((a, b) => near.indexOf(a.progress) - near.indexOf(b.progress));
  const loose = stage === "Displayed" ? standalone.filter(i => displayed.has(i)) : stage === "All" ? standalone : [];
  return { rows, loose, displayed, counts, near };
}

function SetRow({ progress, items, displayed, toggle, expanded, total, have }: {
  progress?: SetProgress;
  items: CultureItem[];
  displayed: Set<CultureItem>;
  toggle: (name: string, value: boolean) => void;
  expanded: boolean;
  total: number;
  have: number;
}) {
  const [open, setOpen] = useState(expanded);
  const set = progress?.set;
  const done = progress?.done;
  return (
    <div className={"cuset" + (done ? " done" : "")}>
      <Button className="cusethd" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="cuarrow">{open ? "▾" : "▸"}</span>
        <span className="cusetnm">
          {done ? "✓ " : ""}{set?.label ?? "No set · attractiveness only"}
          {set?.dlc && <small>{set.dlc} DLC</small>}
          {progress?.missing.length === 1 && have > 0 && <small>Missing {progress.missing[0].n}</small>}
        </span>
        <progress max={total} value={have} aria-label={set?.label ?? "No set"} />
        <span className={"num cucount" + (done ? " ok" : have ? " part" : "")}>{have}/{total}</span>
      </Button>
      {open && (
        <div className="cusetbd">
          {set?.effect && <p className="cueffect"><b>{done ? "Active bonus" : "Set bonus"}</b> · {set.effect}</p>}
          {progress && have > 0 && progress.missing.length > 1 && (
            <p className="cumiss"><b>Missing</b> · {progress.missing.map(i => i.n + " (" + i.r + ")").join(", ")}</p>
          )}
          <div className="cultureItems">
            {items.map(i => {
              const on = displayed.has(i);
              const details = [i.r, "+" + i.a + " attractiveness", i.dlc && i.dlc + " DLC"].filter(Boolean).join(" · ");
              return (
                <Chip key={i.n} on={on} className={"cuitem rar" + i.r}
                  title={on ? "Remove from display" : "Mark as displayed"}
                  onClick={() => toggle(i.n, !on)}>
                  <span>{on ? "✓ " : ""}{i.n}</span>
                  <small>{details}</small>
                </Chip>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export default function CultureBlock({ initiallyOpen, island, progress: p, results, stage, searching, onChange }: {
  island: string;
  initiallyOpen?: boolean;
  progress: BuildingProgress;
  results: ReturnType<typeof collections>;
  stage: Stage;
  searching: boolean;
  onChange: (name: string, value: boolean) => void;
}) {
  const {ask, dialog} = useActionDialog();
  const { data, clearIslandCulture } = useCompanion();
  const { b } = p;
  const { rows, loose, displayed } = results;
  const [browsing, setBrowsing] = useState(!!initiallyOpen || stage !== "All");
  const [searchOpen, setSearchOpen] = useState(true);
  const open = searching ? searchOpen : browsing;
  const setOpen = searching ? setSearchOpen : setBrowsing;
  const next = results.near;
  const count = data.islandCulture[island]?.[b.id]?.length || 0;
  const shared = {
    expanded: searching || stage === "One away" || stage === "Displayed" || stage === "Complete",
    displayed,
    toggle: onChange,
  };
  return (
    <section className="cublk" aria-label={island + " · " + b.label}>
      {dialog}
      <Button className="cuhd" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="cuarrow">{open ? "▾" : "▸"}</span>
        <span className="cunm">{CULTURE_EMOJI[b.id]} {b.label}</span>
        <span className="cusum">{p.have}/{p.total} {b.noun}s · {p.complete}/{b.sets.length} sets · +{p.attract} attractiveness</span>
        {!!next.length && <span className="cunext">One piece away · {next[0].missing[0].n}{next.length > 1 && ` +${next.length - 1} more`}</span>}
      </Button>
      {open && (
        <div className="cubd">
          <div className="curow">
            <span>Tap an item to display or remove it here.</span>
            {count > 0 && <Button variant="ghost" className="linkbtn" onClick={() => ask({title:`Empty ${island}'s ${b.label}? Remove all ${count} displayed ${count === 1 ? "item" : "items"}, including those hidden by filters?`, action:"Empty", submit:()=>clearIslandCulture(island, b.id)})}>Empty {b.label}</Button>}
          </div>
          {rows.map(({ progress, items }) => (
            <SetRow key={progress.set.id + searching} progress={progress} items={items}
              have={progress.have} total={progress.total} {...shared} />
          ))}
          {!!loose.length && <SetRow key={String(searching)} items={loose} have={p.loose.length} total={b.loose.length} {...shared} />}
        </div>
      )}
    </section>
  );
}
