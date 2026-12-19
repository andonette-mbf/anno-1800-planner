import { residentUse, type IslandSupply } from "@/lib/ledger";
import type { Game } from "@/lib/games";
import type { PopCfg } from "@/lib/store";
import { GoodIcon } from "./GoodIcon";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";
import { Button } from "./ui/button";

export function SupplyPriorities({ game, island, pop, cfg, setPopCfg }: {
  game: Game;
  island: string;
  pop: Record<string, number>;
  cfg: PopCfg;
  setPopCfg: (patch: Partial<PopCfg>) => void;
}) {
  const current: IslandSupply = cfg.supply?.[island] ?? {
    basic: true, wants: true, lifestyle: cfg.lifestyle ? "all" : [],
  };
  const patch = (values: Partial<IslandSupply>) =>
    setPopCfg({ supply: { ...cfg.supply, [island]: { ...current, ...values } } });
  const options = Object.keys(residentUse(pop, game, cfg, {
    basic: false, wants: false, lifestyle: "all",
  })).sort((a, b) => a.localeCompare(b));
  const selected = new Set(current.lifestyle === "all" ? options : current.lifestyle);
  const count = options.filter(g => selected.has(g)).length;
  return (
    <section className="supplyChoices" aria-label={`Supply priorities for ${island}`}>
      <div className="supplyHeading">
        <strong>Supply priorities</strong>
        <span className="muted">{island} only</span>
        <Label>
          <Checkbox checked={current.basic} onCheckedChange={v => patch({ basic: v === true })} />
          Basic needs
        </Label>
        <Label>
          <Checkbox checked={current.wants} onCheckedChange={v => patch({ wants: v === true })} />
          Happiness &amp; luxury
        </Label>
      </div>
      <details>
        <summary>Lifestyle needs <span>{count} of {options.length} selected</span></summary>
        {options.length ? <>
          <div className="supplyGoods">
            {options.map(good => (
              <Label key={good}>
                <Checkbox checked={selected.has(good)} aria-label={`Supply ${good} on ${island}`}
                  onCheckedChange={v => {
                    const next = new Set(selected);
                    if (v) next.add(good);
                    else next.delete(good);
                    patch({ lifestyle: [...next] });
                  }} />
                <GoodIcon game={game} name={good} />{good}
              </Label>
            ))}
          </div>
          <div className="supplyActions">
            <Button variant="outline" title="Include future lifestyle unlocks too"
              onClick={() => patch({ lifestyle: "all" })}>Select all</Button>
            <Button variant="ghost" onClick={() => patch({ lifestyle: [] })}>Clear all</Button>
            {current.lifestyle === "all" && <span>Includes future unlocks</span>}
          </div>
        </> : <p>Available goods appear as residents move in and unlock them.</p>}
      </details>
    </section>
  );
}
