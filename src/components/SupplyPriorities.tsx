import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { residentUse, type IslandSupply } from "@/lib/ledger";
import type { Game } from "@/lib/games";
import { DATASETS } from "@/lib/dataset";
import { lifestyleGate, lifestyleWait, localGood } from "@/lib/lifestyle";
import type { PopCfg } from "@/lib/store";
import { GoodIcon } from "./GoodIcon";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";
import { Button } from "./ui/button";

export function SupplyPriorities({ game, island, pop, cfg, setPopCfg, empire, region = 0, quarters }: {
  /** Build 185: hacienda quarters on the island — their goods are only on offer where some stand. */
  quarters?: Record<string, number>;
  /** Build 165: the save's headcount per tier (lifestyle needs unlock off it)
   *  and this island's region number (for "Local only"). */
  empire?: Record<string, number>;
  region?: number;
  game: Game;
  island: string;
  pop: Record<string, number>;
  cfg: PopCfg;
  setPopCfg: (patch: Partial<PopCfg>) => void;
}) {
  const current: IslandSupply = cfg.supply?.[island] ?? {
    basic: true, wants: "all", lifestyle: cfg.lifestyle ? "all" : [],
  };
  const patch = (values: Partial<IslandSupply>) =>
    setPopCfg({ supply: { ...cfg.supply, [island]: { ...current, ...values } } });
  const picker = (key: "wants" | "lifestyle", title: string) => {
    const options = Object.keys(residentUse(pop, game, cfg, {
      basic: false, wants: [], lifestyle: [], [key]: "all",
    }, undefined, undefined, { quarters })).sort((a, b) => a.localeCompare(b));
    const mode = current[key];
    const selected = new Set(mode === "all" ? options
      : mode === "local" ? options.filter(g => localGood(game, g, region)) : mode);
    // A lifestyle need is counted only once the save has unlocked it for at
    // least one tier living here; until then say what it is waiting for.
    const waiting = (good: string) => {
      if (key !== "lifestyle" || !empire) return "";
      // Build 208: also waits for the building that makes it (Glasses, at 1 Engineer).
      const here = Object.keys(pop).filter(t => pop[t] > 0);
      const rows = here.filter(t => lifestyleGate(game, t, good));
      const waits = (rows.length ? rows : here.slice(0, 1)).map(t => lifestyleWait(game, t, good, empire));
      if (!waits.length || waits.some(w => !w)) return "";
      const g = waits[0]!;
      // Build 167: "1 Obrero", not "1 Obreros".
      const at = g.at;
      const lbl = DATASETS[game].pop[g.by]?.lbl || g.by;
      return `🔒 ${at} ${at === 1 ? lbl.replace(/s$/, "") : lbl}`;
    };
    const count = options.filter(g => selected.has(g)).length;
    return (
      <Disclosure>
        <DisclosureTitle>{title} <span>{count} of {options.length} selected</span></DisclosureTitle>
        {options.length ? <>
          <div className="supplyGoods">
            {options.map(good => (
              <Label key={good}>
                <Checkbox checked={selected.has(good)} aria-label={`Supply ${good} on ${island}`}
                  onCheckedChange={v => {
                    const next = new Set(selected);
                    if (v) next.add(good);
                    else next.delete(good);
                    patch({ [key]: [...next] });
                  }} />
                <GoodIcon game={game} name={good} />{good}
                {waiting(good) && <span className="muted whitespace-nowrap" title="Not counted until the save reaches this">{waiting(good)}</span>}
              </Label>
            ))}
          </div>
          <div className="supplyActions">
            <Button variant="outline" title="Include future unlocks too"
              onClick={() => patch({ [key]: "all" })}>Select all</Button>
            {key === "lifestyle" && region > 0 && (
              <Button variant="outline" title="Only the ones this island's region can make — nothing to ship in"
                onClick={() => patch({ lifestyle: "local" })}>Local only</Button>
            )}
            <Button variant="ghost" onClick={() => patch({ [key]: [] })}>Clear all</Button>
            {mode === "all" && <span>Includes future unlocks</span>}
            {mode === "local" && <span>Local goods only, as they unlock</span>}
          </div>
        </> : <p>Available goods appear as residents move in and unlock them.</p>}
      </Disclosure>
    );
  };
  return (
    <section className="supplyChoices" aria-label={`Supply priorities for ${island}`}>
      <div className="supplyHeading">
        <strong>Supply priorities</strong>
        <span className="muted">{island} only</span>
        <Label>
          <Checkbox checked={current.basic} onCheckedChange={v => patch({ basic: v === true })} />
          Basic needs
        </Label>
      </div>
      {picker("wants", "Happiness & luxury")}
      {picker("lifestyle", "Lifestyle needs")}
    </section>
  );
}
