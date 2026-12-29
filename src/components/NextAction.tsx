"use client";

import { populationRisks, promotionStep, readyPromotion } from "@/lib/taskPriority";
import type { Game } from "@/lib/games";
import { IslandName } from "./IslandName";
import { useState } from "react";
import { BUILD_TASK_NOTE, SHIP_IN, type buildSteps, taskBuilding, taskIsle } from "@/lib/autotasks";
import { growthTitle } from "@/lib/objectives";
import { buildingChoices, GROW_NOTE, LEAVE_NOTE, unlockWhy } from "@/lib/progression";
import { useCompanion, type CompanionData, type QuestItem } from "@/lib/store";
import { itemGood } from "@/lib/ledger";
import { Fa, faEllipsis } from "@/lib/fa";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { BuildStaffing, TaskCalculation, taskPurpose, sharedSupply } from "./TaskCalculation";
import { GoodIcon } from "./GoodIcon";
import { isShort, shortRate, siloLabel, type Ledgers } from "./trackerShared";
import { Button } from "./ui/button";

/** The building a tick on this row records, and how many it asks for — null
 *  for a typed task, a ship-in, a silo or anything else with no count. */
export function taskConstruction(q: QuestItem, island: string | null): { island: string; name: string; n: number } | null {
  if (!island || q.done) return null;
  if (q.note === BUILD_TASK_NOTE) {
    const b = taskBuilding(q.t);
    const n = Number(/build (\d+)× /i.exec(q.t)?.[1]);
    return b && n && !b.startsWith(SHIP_IN) && !/^silo on /i.test(b) ? { island, name: b, n } : null;
  }
  const name = unlockWhy(q) ? /: Build (.+)$/.exec(q.t.trim())?.[1] : undefined;
  return name ? { island, name, n: 1 } : null;
}

// Keep catalogue labels intact for named workshops and collective names.
export function buildTitle(name: string, n: number, silos = 0): string {
  if (silos) return buildTitle(name, n) + siloLabel(n, silos);
  if (n === 1) return "Build 1 " + name;
  if (/^[^:()]+[aeiou]y$/i.test(name)) return `Build ${n} ${name}s`;
  if (/^[^:()]+y$/i.test(name)) return `Build ${n} ${name.slice(0, -1)}ies`;
  if (/[:()]|s$/i.test(name)) return `Build ${n} × ${name}`;
  return `Build ${n} ${name}${/(sh|ch|x|z)$/i.test(name) ? "es" : "s"}`;
}

type Ready = { q: QuestItem; i: number };
type Steps = ReturnType<typeof buildSteps>;

// The requested count is incremental. Read the inventory, since a completed
// task can represent several buildings and completed history can be cleared.
export function ExistingProduction({ island, building, count }: {
  island: string; building: string; count: number;
}) {
  const { data } = useCompanion();
  if (building.startsWith(SHIP_IN)) return null;
  const silo = building.startsWith("Silo on ");
  const name = building.replace(/^Silo on /, "").toLowerCase();
  const existing = (data.islandChecks[island] || []).reduce((sum, c) =>
    c.done && c.t.trim().toLowerCase() === name ? sum + (silo ? c.s || 0 : c.n || 1) : sum, 0);
  return existing ? <small className="text-xs font-semibold">
    {existing} already built · {count} more needed · {existing + count} total
  </small> : null;
}

// One-off construction cost, never a per-minute input. A supply route
// or a factory cannot tell us how many bricks are in the warehouse.
function brickSource(data: CompanionData, island: string, rows: Ledgers[string]) {
  const bricks = rows?.find(r => r.name === "Bricks");
  return bricks?.produced || bricks?.traded || data.islandTrade?.[island]?.includes("Bricks");
}

export function BrickRequirement({ island, name, n, rows }: {
  island: string; name: string; n: number; rows: Ledgers[string];
}) {
  const { data, game, addQuest } = useCompanion();
  if (game !== "anno1800" || name !== "Slaughterhouse") return null;
  const supplied = brickSource(data, island, rows);
  const imports = data.islandSetups?.[island]?.importOnly?.includes("Bricks");
  const factory = !supplied && !imports && !data.islandChecks?.[island]?.some(c => c.done && c.t === "Brick Factory")
    && buildingChoices(data, game, island).find(c => c.name === "Brick Factory");
  return <small className="text-xs font-semibold">
    Check for {5 * n} Bricks before building.
    {!supplied && (imports ? " Import Bricks first." : " Make them from Clay or import them.")}
    {factory && <Button variant="outline" className="ml-2" onClick={() => addQuest(factory.t, factory.note)}>
      Plan Brick Factory
    </Button>}
  </small>;
}

// Apply after ranking as well as in the manually ordered checklist.
// Preserve task indices, filters and island boundaries.
export function bricksFirst<T extends Ready>(list: T[], data: CompanionData, ledgers: Ledgers, game: Game) {
  if (game !== "anno1800") return list;
  const ordered = list.slice();
  for (const task of list) {
    if (task.q.note !== BUILD_TASK_NOTE || taskBuilding(task.q.t) !== "Slaughterhouse") continue;
    const island = taskIsle(data, task.q);
    if (!island || brickSource(data, island, ledgers[island])) continue;
    let before = task;
    for (const name of ["Brick Factory", "Clay Pit"]) {
      const supplier = ordered.find(({q}) => taskIsle(data, q) === island &&
        (taskConstruction(q, island)?.name === name ||
          (q.note === BUILD_TASK_NOTE && taskBuilding(q.t) === SHIP_IN + (name === "Clay Pit" ? "Clay" : "Bricks"))));
      if (!supplier) break;
      if (ordered.indexOf(supplier) > ordered.indexOf(before)) {
        ordered.splice(ordered.indexOf(supplier), 1);
        ordered.splice(ordered.indexOf(before), 0, supplier);
      }
      if (supplier.q.t.endsWith("ship in Bricks")) break;
      before = supplier;
    }
  }
  return ordered;
}

// Rank the end of the chain, not the factory's own output. A flour mill
// feeding a bread shortage is as urgent as the bakery. Keep queue order
// within a need band and retain the original index for every action.
export function residentFirst(ready: Ready[], data: CompanionData, steps: Steps, ledgers: Ledgers, game: Game,
  matches: (task: Ready) => boolean, allowOverdue = false, deferred?: ReadonlySet<string>) {
  // Count recorded work, so time away and opening the tab don't advance
  // the rotation. Clearing completed tasks also restarts the count.
  const completed = game === "anno1800" ? data.quests.filter(q =>
    q.done && (q.note === BUILD_TASK_NOTE || promotionStep(q) || unlockWhy(q))) : [];
  const rotate = completed.length % 5 === 4;
  const fourthNewest = completed.map(q => q.added).sort((a,b) => b-a)[3];
  const riskFor = game === "anno1800" ? populationRisks(data, steps, ledgers) : undefined;
  const ranked = ready.map(({ q, i }) => {
    const island = taskIsle(data, q);
    const building = q.note === BUILD_TASK_NOTE ? taskBuilding(q.t) : null;
    const step = island && building ? steps[island]?.[building] : undefined;
    const shortage = island && step ? ledgers[island]?.find(r =>
      r.name === step.root && (r.res ?? 0) > 0 && isShort(r)) : undefined;
    const promotion = game === "anno1800" && island && readyPromotion(data, q, island, ledgers[island] || []);
    const risk = island && step ? riskFor?.(island, step.good) : undefined;
    const school = promotion && q.t.endsWith(": Build School");
    const rank = risk ? -1 : promotion ? 0.5 : shortage?.cat ?? (shortage ? 4 : 5);
    return { q, i, island, building, step, shortage, risk, rank, school, older: false };
  }).sort((a, b) => a.rank - b.rank);
  if ((rotate || fourthNewest) && !ranked[0]?.risk) {
    // The fifth turn alone can pass unnoticed. Once four later jobs have
    // overtaken a request, keep it visible even between rotation slots.
    const schools = new Set(ranked.filter(x => x.school).map(x => x.island));
    const optional = ranked.filter(x => !(schools.has(x.island) && x.step?.root === "Beer") && (x.shortage?.cat === 1 || x.shortage?.cat === 2) &&
      (!x.q.id || !deferred?.has(x.q.id)) && (matches(x) || allowOverdue) &&
      ((rotate && matches(x)) || (x.q.added > 0 && x.q.added < fourthNewest)));
    const oldest = optional.reduce<typeof optional[number] | undefined>((best, item) =>
      !best || item.q.added < best.q.added ? item : best, undefined);
    if (oldest) {
      // A new supplier may have appeared since the final factory was queued.
      const first = ranked.find(x => x.island === oldest.island && x.step?.root === oldest.step?.root)!;
      if (!first.q.id || !deferred?.has(first.q.id)) {
        first.older = true;
        ranked.splice(ranked.indexOf(first), 1);
        ranked.unshift(first);
      }
    }
  }
  return bricksFirst(ranked, data, ledgers, game);
}

// Keep saved order except where an island's school would follow its beer chain.
export function schoolBeforeBeer(rows: ReturnType<typeof residentFirst>) {
  const ordered = rows.slice();
  for (const school of rows.filter(r => r.school)) {
    const beer = ordered.findIndex(r => !r.risk && r.island === school.island && r.step?.root === "Beer");
    const at = ordered.indexOf(school);
    if (beer >= 0 && beer < at) {
      ordered.splice(at, 1);
      ordered.splice(beer, 0, school);
    }
  }
  return ordered;
}

const purposes: Record<string, string> = {
  School: "Workers need it to become Artisans",
  University: "Artisans need it to become Engineers",
  "Fire Station": "Puts out fires", "Police Station": "Stops riots", Hospital: "Treats illness",
  "Sailing Shipyard": "Builds sailing ships", "Steam Shipyard": "Builds steamships",
  "Trade Union": "For farm and factory specialists", "Town Hall": "For housing specialists",
  "Harbourmaster's Office": "For harbour specialists", Depot: "More storage",
  Pub: "For Farmer happiness", Church: "For Worker happiness",
  "Public Mooring": "Attracts visitors", Pier: "Lets more ships load at once",
  "Repair Crane": "Repairs ships", Zoo: "For animal collections", Museum: "For artefact collections",
};

export function buildingPurpose(name: string, q: QuestItem, game: Game) {
  if (game === "anno1800" && purposes[name]) return purposes[name];
  const good = itemGood(name, game);
  return good ? `For ${good}` : unlockWhy(q)?.split("Unlocked at")[0].trim();
}

export function NextAction({ queue, ledgers, note, review, complete }: {
  complete: (index: number) => void;
  ledgers: Ledgers;
  queue: ReturnType<typeof residentFirst>;
  note: (q: QuestItem) => string;
  review?: (name: string) => void;
}) {
  const { game, data } = useCompanion();
  const [picked, setPicked] = useState<string>();
  const at = picked ? Math.max(0, queue.findIndex(x => x.q.id === picked)) : 0;
  const current = queue[at];
  if (!current) return null;
  const { q, i, island, building, step, shortage } = current;
  const build = taskConstruction(q, island);
  const ship = building?.startsWith(SHIP_IN);
  const text = build ? buildTitle(build.name, build.n, step?.newSilos) : growthTitle(q, island ? q.t.replace(/^[^:]+:\s*/, "") : q.t);
  const label = step?.newSilos ? "Record farms and silos" : ship ? "Bought from trader" : build && build.n > 1 ? `Record all ${build.n} as built` : building || unlockWhy(q) ? "Mark as built" :
    q.note?.startsWith(GROW_NOTE) ? "Mark milestone reached" :
    q.note?.startsWith(LEAVE_NOTE) ? "Clear residents" : "Done";
  const reason = step?.shared ? sharedSupply(step, game) : shortage ? `Residents need ${shortage.name}. Short by ${shortRate(shortage)} t/min.` :
    note(q).replace(/\. Use Add houses under Residents.*/, ".").replace(/ — tick to clear them\.$/, ".");
  return (
    <>
      <div aria-live="polite" aria-atomic="true" className="focusContent py-7 flex items-center gap-4">
        <GoodIcon name={shortage?.name ?? step?.good} game={game} size={44} />
        <div className="min-w-0 [overflow-wrap:anywhere]">
          {island && <div className="text-sm font-semibold text-muted-foreground"><IslandName name={island} review={review} /></div>}
          <h3 className="my-1 text-2xl leading-tight">{text.charAt(0).toUpperCase() + text.slice(1)}</h3>
          {island && step ? <div>{taskPurpose(data, game, island, step)}</div>
            : build && <div>{buildingPurpose(build.name, q, game)}</div>}
          <Collapsible key={q.t}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" aria-label={`More for ${q.t}`}><Fa icon={faEllipsis} /></Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="flex flex-col items-start gap-1">
              {island && building && step && <ExistingProduction island={island} building={building} count={step.count} />}
              {build && <BrickRequirement {...build} rows={ledgers[build.island]} />}
              {build && <BuildStaffing {...build} />}
              {current.risk && <strong>Population at risk · {current.risk}</strong>}
              {current.older && <small>Giving an older supply task a turn</small>}
              {reason && <div className="text-sm text-muted-foreground">{reason}</div>}
              {island && step && <TaskCalculation key={q.t} island={island} step={step} review={review} />}
            </CollapsibleContent>
          </Collapsible>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => { setPicked(undefined); complete(i); }}>{label}</Button>
        {queue.length > 1 && <Button variant="outline" onClick={() => setPicked(queue[(at + 1) % queue.length].q.id)}>
          Something else
        </Button>}
        {island && review && <Button variant="ghost" onClick={() => review(island)}>View island</Button>}
      </div>
    </>
  );
}
