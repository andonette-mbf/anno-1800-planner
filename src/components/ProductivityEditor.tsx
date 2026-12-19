import { useMemo } from "react";
import type { Game } from "@/lib/games";
import { islandSockets, suggestItems } from "@/lib/items";
import { islandLedger } from "@/lib/ledger";
import type { CheckItem, Productivity } from "@/lib/store";
import { Dropdown } from "./ui/Dropdown";
import { Input } from "./ui/input";
import { Button } from "./ui/button";

export function ProductivityEditor({ line, game, region, placed, onChange }: {
  line: CheckItem;
  game: Game;
  region: string;
  placed: Record<string, string[]>;
  onChange: (mod?: Productivity) => void;
}) {
  const n = line.n || 1;
  const mod = line.productivity;
  const covered = mod?.covered ?? n;
  const choices = useMemo(() => {
    const bonuses = new Map<string, number>();
    for (const socket of islandSockets(game)) {
      const hits = suggestItems(socket, [{ name: line.t, n: 1, kind: "prod" }], [], Infinity, region, Infinity);
      for (const { item } of hits) {
        const match = item.fx?.match(/productivity:?\s*\+(\d+)\s*%|\+(\d+)\s*%\s*productivity/i);
        if (match) bonuses.set(item.n, Number(match[1] || match[2]));
      }
    }
    return bonuses;
  }, [game, region, line.t]);
  const here = new Set(Object.values(placed).flat());
  const output = islandLedger([line], game).find(r => r.produced > 0);
  return <div className="productionEdit">
    <strong>Productivity</strong>
    {choices.size > 0 && <Dropdown
      ariaLabel={`Specialist for ${line.t}`}
      value={mod?.specialist || ""}
      placeholder="Choose specialist"
      options={[...choices].sort(([a], [b]) => Number(here.has(b)) - Number(here.has(a)))
        .map(([value, bonus]) => ({ value, label: `${value} +${bonus}%${here.has(value) ? " · placed" : ""}` }))}
      onChange={specialist => onChange({ specialist, covered, percent: 100 + choices.get(specialist)! })}
    />}
    <label>In-game total <Input type="number" min={1} step="any"
      aria-label={`Total productivity for ${line.t}`}
      key={mod?.specialist || (mod ? "manual" : "default")}
      defaultValue={mod && !mod.specialist ? mod.percent : ""}
      placeholder="Auto"
      onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
      onBlur={e => {
        const value = e.currentTarget.valueAsNumber;
        if (value > 0) onChange({ percent: value, covered });
        else if (!mod?.specialist) onChange();
      }}
    />%</label>
    {mod && <>
      <label>Applies to <Input type="number" min={1} max={n}
        aria-label={`Buildings covered for ${line.t}`}
        key={covered} defaultValue={covered}
        onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
        onBlur={e => {
          const count = Math.max(1, Math.min(n, Math.floor(Number(e.currentTarget.value))));
          e.currentTarget.value = String(count);
          if (count !== covered) onChange({ ...mod, covered: count });
        }}
      /> of {n}</label>
      <Button variant="outline" onClick={() => onChange()}>Reset</Button>
    </>}
    {output && <b>{Number(output.produced.toFixed(3))} t/min</b>}
    <small className="muted">Choose one productivity bonus or enter a total including power and silos.
      Coverage starts with upgraded buildings. Other item effects and socket placements stay unchanged.</small>
  </div>;
}
