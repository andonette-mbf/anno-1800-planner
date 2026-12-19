import { DATASETS } from "@/lib/dataset";
import { fmt } from "@/lib/data";
import type { Game } from "@/lib/games";
import { constructionSteps, type LedgerRow } from "@/lib/ledger";
import { useCompanion } from "@/lib/store";
import { GoodIcon } from "./GoodIcon";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";
import { Dropdown } from "./ui/Dropdown";

export function BuildList({ island, game, region, rows }: {
  island: string;
  game: Game;
  region: number;
  rows: LedgerRow[];
}) {
  const { data, recordBuilt, addIslandLink, setIslandOff } = useCompanion();
  const steps = constructionSteps(rows, game, region, data.islandTrade?.[island]);
  if (!steps.length) return null;
  const items = data.islandChecks?.[island] || [];
  const total = steps.reduce((sum, s) => sum + s.count, 0);
  const titles = DATASETS[game].needsModel === "thresholds"
    ? ["Basic needs", "Happiness & luxury", "Lifestyle needs"] : [];
  const groups = new Map<string, typeof steps>();
  for (const step of steps) {
    const title = titles[step.priority] || "Production inputs";
    const group = groups.get(title) ?? [];
    group.push(step);
    groups.set(title, group);
  }
  const renderStep = ({ good, building, count, forGoods, importTpm }: typeof steps[number]) => {
    const index = items.findIndex(c => c.t.trim().toLowerCase() === building?.toLowerCase());
    const line = items[index];
    const built = line?.done ? line.n || 1 : 0;
    const paused = line?.done && line.off;
    const row = rows.find(r => r.name === good);
    const sources = data.islands.filter(n => n !== island &&
      !row?.imp?.some(i => i.from.toLowerCase() === n.toLowerCase()));
    const hint = forGoods.length ? `For ${forGoods.join(", ")}` : `Makes ${good}`;
    return (
      <div className="buildLine" key={good}>
        {building && !paused ? (
          <Label>
            <Checkbox checked={false} aria-label={`Build ${count} × ${building}`}
              onCheckedChange={() => recordBuilt(island, building, built + count)} />
            <GoodIcon name={good} game={game} />
            <span>{count} × {building}<small>{hint}</small></span>
          </Label>
        ) : paused ? (
          <Button variant="outline" onClick={() => setIslandOff(island, index, false)}>
            Resume {building}
          </Button>
        ) : (
          <span>Source {good}<small>{fmt(importTpm)} t/min{forGoods.length ? " · " + hint : ""}</small></span>
        )}
        <div className="buildActions">
          {building && count > 1 && !paused && (
            <Button variant="outline" aria-label={`Build one ${building}`}
              onClick={() => recordBuilt(island, building, built + 1)}>+1</Button>
          )}
          {sources.length > 0 && (
            <Dropdown className="trlink" value=""
              ariaLabel={`Import ${good} from another island`}
              placeholder={`import ${good}…`}
              onChange={v => v && addIslandLink(good, v, island)}
              options={sources.map(o => ({ value: o, label: o }))} />
          )}
        </div>
      </div>
    );
  };
  return (
    <section className="iledgfix buildList" aria-label="Production checklist">
      <header>
        <strong>{total ? "What to build" : "Supplies needed"}</strong>
        {total > 0 && <span>{total} building{total === 1 ? "" : "s"} left</span>}
      </header>
      {titles.length ? [...groups].map(([title, group]) => (
        <details key={title} open>
          <summary>{title} <span>{group.length}</span></summary>
          {group.map(renderStep)}
        </details>
      )) : steps.map(renderStep)}
    </section>
  );
}
