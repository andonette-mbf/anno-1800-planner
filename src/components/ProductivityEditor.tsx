import { Label } from "./ui/label";
import { withWoodAsh, farmSeed, seeds, seedItem } from "@/lib/seeds";
import { useMemo } from "react";
import { normalRun, specialists,rome } from "@/lib/rome";
import { GAME_CONTENT,type Game } from "@/lib/games";
import { islandSockets, suggestItems } from "@/lib/items";
import { lineBase, lineOut } from "@/lib/ledger";
import type { CheckItem, Productivity } from "@/lib/store";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { Button } from "./ui/button";

export function ProductivityEditor({ ashCount, line, game, region, placed, packs=0,onChange }: {
  ashCount?: number;
  line: CheckItem;
  game: Game;
  packs?:number;
  region: string;
  placed: Record<string, string[]>;
  onChange: (mod?: Productivity) => void;
}) {
  const n = line.n || 1;
  const mod = line.productivity;
  const covered = mod?.covered ?? n;
  const choices = useMemo(() => {
    const bonuses = new Map<string, number>();
    if(game==="anno117"){
      for(const [,item] of specialists){
        const r=normalRun(item.n,line.t,GAME_CONTENT[game].regionNum[region],packs);
        if(r) bonuses.set(item.n,Number((100*r[3]*rome.factories[r[2]].s/60-100).toFixed(3)));
      }
      return bonuses;
    }
    if (game === "anno1800") for (const seed of seeds.values()) {
      if (seed.targets.includes(line.t.trim().toLowerCase())) bonuses.set(seed.name, seed.percent - 100);
    }
    for (const socket of islandSockets(game)) {
      const hits = suggestItems(socket, [{ name: line.t, n: 1, kind: "prod" }], [], Infinity, region, Infinity);
      for (const { item } of hits) {
        if (farmSeed(line) && item.n === "Wood Ash") continue;
        const match = item.fx?.match(/productivity:?\s*\+(\d+)\s*%|\+(\d+)\s*%\s*productivity/i);
        if (match) bonuses.set(item.n, Number(match[1] || match[2]));
      }
    }
    return bonuses;
  }, [game, region, line,packs]);
  const here = new Set(Object.values(placed).flat());
  const base = lineBase(line.t, game);
  const made = Number(lineOut(withWoodAsh(line, ashCount), game,packs,GAME_CONTENT[game].regionNum[region]).toFixed(3));
  const seed = game === "anno1800" && farmSeed(line);
  const typed = !!mod && !mod.specialist;
  return <div className="flex min-w-0 flex-wrap items-center gap-3 border-t border-(color:--line) pt-3 [&_label]:flex [&_label]:flex-wrap [&_label]:items-center [&_label]:gap-2 [&_input]:w-20 [&_small]:basis-full">
    {/* Build 210: the number the game shows, typed straight in. It is stored
        as the line's total % over every building, so it replaces power, silos
        and a worker shortage for them. */}
    {base > 0 && <Label className="basis-full font-semibold">Output <Input type="number" min={0} step="any"
      className="w-20!"
      aria-label={`Tonnes per minute for ${line.t}`}
      key={`${typed ? "typed" : "auto"}:${made}`}
      defaultValue={typed ? made : ""}
      placeholder={String(made)}
      onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
      onBlur={e => {
        const value = e.currentTarget.valueAsNumber;
        if (value > 0) {
          if (!typed || Math.abs(value - made) > 1e-9) onChange({ percent: (value / (n * base)) * 100, covered: n });
        } else if (typed) onChange();
      }}
    /> t/min <span className="font-normal">{typed ? "Manual" : "Calculated"}</span></Label>}

    {choices.size > 0 && <Dropdown
      className="max-w-full" ariaLabel={`Specialist for ${line.t}`}
      value={mod?.specialist || ""}
      placeholder="Choose specialist"
      options={[...choices].sort(([a], [b]) => Number(here.has(b)) - Number(here.has(a)))
        .map(([value, bonus]) => ({ value, label: seedItem(value) ? `${value} · ${100 + bonus}%` : `${value} ${bonus>=0?"+":""}${bonus}%${here.has(value) ? " · placed" : ""}` }))}
      onChange={specialist => onChange({ specialist, covered: seedItem(specialist) ? n : covered, percent: 100 + choices.get(specialist)! })}
    />}
    <Label>Productivity <Input type="number" min={1} step="any"
      aria-label={`Total productivity for ${line.t}`}
      key={mod?.specialist || (mod ? `manual:${mod.percent}` : "default")}
      defaultValue={mod && !mod.specialist ? Number(mod.percent.toFixed(2)) : ""}
      placeholder="Auto"
      onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
      onBlur={e => {
        const value = e.currentTarget.valueAsNumber;
        if (value > 0) onChange({ percent: value, covered });
        else if (!mod?.specialist) onChange();
      }}
    />%</Label>
    {mod && <>
      <Label>Applies to <Input type="number" min={1} max={n}
        aria-label={`Buildings covered for ${line.t}`}
        key={covered} defaultValue={covered}
        onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
        onBlur={e => {
          const count = Math.max(1, Math.min(n, Math.floor(Number(e.currentTarget.value))));
          e.currentTarget.value = String(count);
          if (count !== covered) onChange({ ...mod, covered: count });
        }}
      /> of {n}</Label>
      <Button variant="outline" onClick={() => onChange()}>Reset</Button>
    </>}
    {seed && mod && ashCount !== undefined && <>
      <Label>Wood Ash +30% <Input type="number" min={0} max={covered}
        aria-label={`Wood Ash coverage for ${line.t}`}
        key={`ash:${ashCount}`} defaultValue={ashCount}
        onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
        onBlur={e => {
          const count = Math.max(0, Math.min(covered, Math.floor(Number(e.currentTarget.value))));
          e.currentTarget.value = String(count);
          if (count !== ashCount) onChange({ ...mod, ashCovered: count });
        }}
      /> of {covered} seeded farms</Label>
      <small className="muted">Trade Union items are pooled. {mod.ashCovered == null
        ? ashCount ? "Assuming all seeded farms are in range." : "Set how many are in range."
        : "Using your coverage."} Count only farms with the extra 15% fields. Set 0 for none.</small>
    </>}
    {seed ? <small className="muted">{seed.crop} via Trade Union · {covered === n
      ? `New farms planned at ${seed.percent + (ashCount === n ? 30 : 0)}%` : "Only the selected farms use this seed"}</small> :
    <small className="muted">Enter output or productivity to override power, silo and staffing estimates. Inputs adjust to match.</small>}
  </div>;
}
