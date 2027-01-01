"use client";

import { DATASETS } from "@/lib/dataset";
import { TierPortrait } from "./ResidentExtras";
import { isCapital } from "@/lib/advisor";
import { EXISTING_HAPPINESS, NEW_TIER_SUPPLY, PLANNED_FACTORY, priorityTime, queuedAt, populationRisks, readyPromotion, serviceCategory, serviceNeed, supplyPriorities } from "@/lib/taskPriority";
import type { Game } from "@/lib/games";
import { SupplyPickup } from "./SupplyPickup";
import { IslandName } from "./IslandName";
import { useState } from "react";
import { BUILD_TASK_NOTE, SHIP_IN, taskBuildSteps, type buildSteps, taskBuilding, taskIsle } from "@/lib/autotasks";
import { growthTitle } from "@/lib/objectives";
import { firstSettlement, chosenBuilding, buildingChoices, GROW_NOTE, LEAVE_NOTE, unlockWhy } from "@/lib/progression";
import { useCompanion, type CompanionData, type QuestItem } from "@/lib/store";
import { running } from "@/lib/islandSetup";
import { lineInputs } from "@/lib/ledger";
import { Fa, faEllipsis } from "@/lib/fa";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { RecordSupplyBuild, BuildLocation, importProgress, BuildStaffing, TaskCalculation, taskPurpose, sharedSupply } from "./TaskCalculation";
import { GoodIcon } from "./GoodIcon";
import { iconGoodName, isShort, shortRate, siloLabel, type Ledgers } from "./trackerShared";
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
function materialSource(data: CompanionData, island: string, rows: Ledgers[string], good: string) {
  const row = rows?.find(r => r.name === good);
  return row?.produced || row?.traded || data.islandTrade?.[island]?.includes(good);
}

const FIRST_WINDOWS = -0.5;
export function windowSource(data: CompanionData) {
  return data.islands.find(name => running(data.islandChecks?.[name] || [], "Window Makers"));
}

export function ConstructionRequirement({ island, name, n, rows }: {
  island: string; name: string; n: number; rows: Ledgers[string];
}) {
  const { data, game, addQuest } = useCompanion();
  if (game !== "anno1800" || (name !== "Slaughterhouse" && name !== "Cannery")) return null;
  const windows = name === "Cannery";
  const good = windows ? "Windows" : "Bricks";
  const maker = windows ? "Window Makers" : "Brick Factory";
  const supplied = materialSource(data, island, rows, good);
  const imports = data.islandSetups?.[island]?.importOnly?.includes(good);
  const source = windows && windowSource(data);
  const factory = !source && !supplied && !imports && !data.islandChecks?.[island]?.some(c => c.done && c.t === maker)
    && buildingChoices(data, game, island).find(c => c.name === maker);
  return <small className="text-xs font-semibold">
    Check for {windows ? good : `${5 * n} Bricks`} before building.
    {!supplied && source && source !== island && ` Bring Windows from ${source}.`}
    {!windows && !supplied && imports && ` Import ${good} first.`}
    {factory && <Button variant="outline" className="ml-2" onClick={() => addQuest(factory.t, factory.note)}>
      Plan {maker}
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
    if (!island || materialSource(data, island, ledgers[island], "Bricks")) continue;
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

type LifestyleUse = { good: string; tier: string };

// One supply step can feed several chains. Pigs for Sausages can also
// supply Tallow for Soap. Keep the consuming tier alongside each good.
function lifestyleUses(steps: Steps[string], rows: Ledgers[string]) {
  const uses = new Map<string, LifestyleUse[]>();
  const inputs = new Map<string, Set<string>>();
  for (const step of Object.values(steps)) {
    for (const product of step.forGoods ?? []) {
      if (!inputs.has(product)) inputs.set(product, new Set());
      inputs.get(product)!.add(step.good);
    }
  }
  const ds = DATASETS.anno1800;
  for (const row of rows) {
    if (!isShort(row)) continue;
    for (const { tier, tpm } of row.consumers ?? []) {
      if (tpm <= 0 || !Object.entries(ds.pop[tier]?.n ?? {}).some(([id, need]) =>
        need[1] === 2 && ds.goods[id]?.name === row.name)) continue;
      const chain = new Set([row.name]);
      for (const good of chain) {
        if (!uses.has(good)) uses.set(good, []);
        uses.get(good)!.push({ good: row.name, tier });
        for (const input of inputs.get(good) ?? []) chain.add(input);
      }
    }
  }
  return uses;
}

export function taskLifestyles(game: Game, steps: Steps, ledgers: Ledgers) {
  const cache = new Map<string, ReturnType<typeof lifestyleUses>>();
  return (island?: string | null, good?: string) => {
    if (game !== "anno1800" || !island || !good || !steps[island]) return;
    if (!cache.has(island)) cache.set(island, lifestyleUses(steps[island], ledgers[island] ?? []));
    return cache.get(island)?.get(good);
  };
}

// Rank the end of the chain, not the factory's own output. A flour mill
// feeding a bread shortage is as urgent as the bakery. Keep queue order
// within a need band and retain the original index for every action.
export function residentFirst(ready: Ready[], data: CompanionData, steps: Steps, ledgers: Ledgers, game: Game) {
  const priority = game === "anno1800" ? supplyPriorities(steps, ledgers, data) : undefined;
  const riskFor = game === "anno1800" ? populationRisks(data, steps, ledgers, "residents") : undefined;
  const ranked = ready.map(({ q, i }) => {
    const island = taskIsle(data, q);
    const building = q.note === BUILD_TASK_NOTE ? taskBuilding(q.t) : null;
    const step = island && building ? steps[island]?.[building] : undefined;
    const shortage = island && step ? ledgers[island]?.find(r =>
      r.name === step.root && (r.res ?? 0) > 0 && isShort(r)) : undefined;
    const promotion = game === "anno1800" && island && readyPromotion(data, q, island, ledgers[island] || []);
    const risk = island && step && q.deferredAt == null ? riskFor?.(island, step.good) : undefined;
    const direct = island && step ? priority?.(island, step.good) : undefined;
    const supply = direct ?? (island && step ? priority?.(island, step.root) : undefined);
    const service = priority && island ? serviceNeed(q, data, island) : undefined;
    const settling = !!(priority && island && firstSettlement(data, island, q));
    const rank = risk ? -1 : settling ? 0 : promotion ? 0.5 : service ?? supply?.rank ?? shortage?.cat ??
      (priority && step?.priority !== undefined ? step.priority : shortage ? 4 : 5);
    const root = supply?.root ?? step?.root;
    const restoring = !!priority && rank === EXISTING_HAPPINESS;
    const planned = priority && chosenBuilding(q);
    const product = planned ? iconGoodName(planned, game) : step?.good;
    const inputs = planned ? lineInputs(planned, game) : [];
    const category = priority && island ? serviceCategory(q,data,island) ?? supply?.cat ?? shortage?.cat ?? step?.priority : undefined;
    return { q, i, island, building, step, shortage, risk, rank, root, category, blocked: direct?.blocked, settling, chronological: false, priorityTime: Infinity, level: settling ? -1 : risk || rank === 0 ? supply?.level ?? 0 : 0, restoring, planned, product, inputs, firstWindows: false };
  });
  if (!priority) return ranked.sort((a,b) => a.rank - b.rank);

  // The forecast already includes an accepted factory, so its suppliers
  // exist as shortage steps but the factory itself is a separate quest.
  // Reconnect them using the recipe, without counting it as built.
  // The first domestic Windows line unlocks construction across the save.
  // A later local factory is an ordinary choice, even on another island.
  const first = !windowSource(data) && ranked.find(row =>
    row.planned === "Window Makers" || row.building === "Window Makers");
  for (const factory of ranked) {
    if ((!factory.planned && factory !== first) || !factory.island) continue;
    const target = factory === first ? FIRST_WINDOWS : PLANNED_FACTORY;
    if (!factory.product) {
      factory.rank = Math.min(factory.rank, PLANNED_FACTORY);
      continue;
    }
    const chain = new Set([factory.product]);
    const members = ranked.filter(x => x.island === factory.island && x.product);
    for (const good of chain) {
      for (const row of members) {
        if (row.product === good) for (const input of row.inputs) chain.add(input);
        if (row.step?.forGoods?.includes(good)) chain.add(row.product!);
      }
    }
    for (const member of members) {
      if (!chain.has(member.product!) || member.rank <= target) continue;
      member.root = factory.product;
      member.rank = target;
      member.firstWindows = target === FIRST_WINDOWS;
      if (member.firstWindows) member.restoring = false;
      if (member.step) member.step = { ...member.step, root: factory.product };
    }
  }
  // A newly unlocked basic need can be prepended in storage. Keep older
  // chains first within the same priority, respecting explicit deferrals.
  const key = (row: typeof ranked[number]) => JSON.stringify([row.rank, row.island, row.root]);
  const ages = new Map<string, number>();
  for (const row of ranked) {
    if (!row.root || !row.product || (row.rank !== 0 && row.rank !== NEW_TIER_SUPPLY)) continue;
    const id = key(row);
    if (row.product === row.root || !ages.has(id)) ages.set(id, row.q.deferredAt ?? row.q.added);
  }
  ranked.sort((a,b) => a.rank - b.rank || a.level - b.level ||
    (ages.get(key(a)) ?? 0) - (ages.get(key(b)) ?? 0));
  const groups = new Map<string, typeof ranked>();
  const batches = ranked.map(row => {
    if (!row.root || !row.product || ![-1, FIRST_WINDOWS, 0, 1, 2, EXISTING_HAPPINESS, PLANNED_FACTORY, NEW_TIER_SUPPLY].includes(row.rank)) return [row];
    const id = key(row);
    const batch = groups.get(id);
    if (batch) { batch.push(row); return []; }
    const first = [row];
    groups.set(id, first);
    return first;
  });
  // An input such as Iron can belong to two chains. Emit it once, before
  // the first consumer, without pulling the other factory forward.
  const ordered: typeof ranked = [];
  const seen = new Set<number>();
  function emit(row: typeof ranked[number]) {
    if (seen.has(row.i)) return;
    seen.add(row.i);
    if (row.product && groups.has(key(row))) {
      for (const supplier of ranked) {
        if (supplier.rank !== row.rank || supplier.island !== row.island || !supplier.product) continue;
        if (supplier.step?.forGoods?.includes(row.product) || row.inputs.includes(supplier.product)) emit(supplier);
      }
    }
    ordered.push(row);
  }
  // Queue whole chains by the final job's arrival. An input added later
  // belongs to that job. Protect previously covered demand before expansion.
  const cannery = first && ranked.find(x => x.building === "Cannery" && x.island === first.island);
  const pending = batches.filter(batch => batch.length).map(batch => {
    const end = batch.find(x => x.root && x.product === x.root) ?? batch[0];
    // The manually requested first Windows supply is a prerequisite for
    // the waiting Cannery, so keep it with that job.
    const since = end.firstWindows && cannery ? Math.min(queuedAt(end.q), queuedAt(cannery.q)) : queuedAt(end.q);
    // Reaching a milestone unlocks both supplies and another population
    // target. Let the supplies from that same edit support the next target.
    const growth = end.rank === 5 && !!end.q.note?.startsWith(GROW_NOTE);
    // A player-set dependency is one job too. Finish the task they just
    // unblocked before moving on, unless residents are at risk.
    const resume = batch.some(x => x.q.wr === "deps" && !x.q.deferredAt && x.i === ready[0]?.i);
    // A supplier and its factory often have the same history. Credit the
    // most skipped step once, so longer recipes get no automatic advantage.
    const passed = Math.max(...batch.map(x => x.q.passed ?? 0),
      end.firstWindows && cannery ? cannery.q.passed ?? 0 : 0);
    const blocked = batch.some(x => x.blocked) && !batch.some(x => x.q.deferredAt != null);
    return { batch, blocked, risk: batch.some(x => !!x.risk), since, growth, resume,
      island: end.island, passed, priority: priorityTime(since, passed) };
  });
  const dated = pending.filter(b => b.since > 0);
  const chronological = pending.some(b => b.passed || b.batch.some(x => x.q.deferredAt != null)) || (new Set(dated.map(b => b.since)).size > 1
    && ranked.some(x => x.building || x.planned || x.q.note?.startsWith(GROW_NOTE) || unlockWhy(x.q)));
  if (chronological) {
    // A boosted population goal still needs supplies unlocked alongside it.
    for (const goal of pending.filter(b => b.growth && b.passed)) {
      for (const job of pending) {
        if (job.island === goal.island && job.since === goal.since && job.batch[0].step)
          job.priority = Math.min(job.priority, goal.priority);
      }
    }
    for (const job of pending) for (const row of job.batch) {
      row.chronological = true;
      row.priorityTime = job.priority;
    }
    pending.sort((a,b) => Number(b.risk) - Number(a.risk) ||
      (a.risk && b.risk ? a.batch[0].level - b.batch[0].level : 0) || Number(b.resume) - Number(a.resume) ||
      Number(b.blocked) - Number(a.blocked) || a.priority - b.priority || Number(a.growth) - Number(b.growth) || b.passed - a.passed);
    // Waiting credit must not put a new happiness chain before a basic
    // service on the same island. Reorder only their slots, keeping other
    // islands, player reminders, urgent repairs and explicit moves in place.
    const slots = new Map<string, number[]>();
    pending.forEach((job, i) => {
      if (!job.island || job.risk || job.resume || job.batch.some(x => x.q.deferredAt)) return;
      const row = job.batch[0];
      if (serviceNeed(row.q, data, job.island) !== 0 && !(row.rank === 1 && row.step)) return;
      if (!slots.has(job.island)) slots.set(job.island, []);
      slots.get(job.island)!.push(i);
    });
    for (const indexes of slots.values()) {
      const jobs = indexes.map(i => pending[i]).sort((a,b) => a.batch[0].rank - b.batch[0].rank);
      indexes.forEach((i,j) => { pending[i] = jobs[j]; });
    }
  }
  for (const job of pending) job.batch.forEach(emit);
  return bricksFirst(ordered, data, ledgers, game);
}

// Apply the same ranking in the checklist without moving personal tasks,
// mixing islands or rewriting stored indices. Repairs still lead globally.
export function checklistOrder(ranked: ReturnType<typeof residentFirst>, visible: Ready[]) {
  if (ranked.some(x => x.chronological)) return ranked;
  const byIndex = new Map(ranked.map(row => [row.i, row]));
  const queues = new Map<string, typeof ranked>();
  for (const row of ranked) {
    if (!row.island || row.rank < 0 || row.rank > 2) continue;
    if (!queues.has(row.island)) queues.set(row.island, []);
    queues.get(row.island)!.push(row);
  }
  const ordered = ranked.filter(row => row.rank < 0);
  for (const {i} of visible) {
    const row = byIndex.get(i)!;
    if (row.rank >= 0) ordered.push(row.island && row.rank <= 2 ? queues.get(row.island)!.shift()! : row);
  }
  // Move first settlements ahead of routine island work only. Keep a
  // personal reminder or a just-unblocked manual task in its own slot.
  const routine = (row: typeof ranked[number]) => row.rank >= 0 &&
    (row.rank <= 2 || row.q.note?.startsWith(GROW_NOTE));
  const slots = ordered.filter(routine);
  if (!slots.some(row => row.settling)) return ordered;
  slots.sort((a,b) => Number(b.settling) - Number(a.settling));
  let at = 0;
  return ordered.map(row => routine(row) ? slots[at++] : row);
}

export function NeedBadge({category, lifestyle, shownGood}:{
  category?: number; lifestyle?: LifestyleUse[]; shownGood?: string;
}) {
  if (lifestyle?.length) return <>
    {category !== 2 && <NeedBadge category={category} />}
    {lifestyle.map(({good, tier}) => {
      const label = `${good} · ${DATASETS.anno1800.pop[tier].lbl} · Lifestyle`;
      return <span key={good + tier} role="img" aria-label={label} title={label}
        className="inline-flex items-center gap-1 align-middle text-sm font-medium">
        {good !== shownGood && good}
        <TierPortrait game="anno1800" tier={tier} size={26} />
        <span className="inline-flex size-5 items-center justify-center rounded-full bg-purple-900 text-xs font-bold text-white">L</span>
      </span>;
    })}
  </>;

  const badge = category===undefined ? undefined : [
    ["Need","bg-blue-100 text-blue-900 border-blue-300"],
    ["Want","bg-amber-100 text-amber-950 border-amber-400"],
    ["Lifestyle","bg-purple-100 text-purple-900 border-purple-300"],
  ][category];
  if (!badge) return null;
  const [label,colour] = badge;
  return <span role="img" aria-label={label} title={label}
    className={"needLabel inline-flex shrink-0 items-center justify-center rounded-sm border px-1.5 py-0.5 text-xs font-medium leading-none align-middle "+colour}>{label}</span>;
}

const purposes: Record<string, string> = {
  "Fire Station": "Puts out fires", "Police Station": "Stops riots", Hospital: "Treats illness",
  "Sailing Shipyard": "Builds sailing ships", "Steam Shipyard": "Builds steamships",
  "Trade Union": "For farm and factory specialists", "Town Hall": "For housing specialists",
  "Harbourmaster's Office": "For harbour specialists", Depot: "More storage",
  "Public Mooring": "Attracts visitors", Pier: "Lets more ships load at once",
  "Repair Crane": "Repairs ships", Zoo: "For animal collections", Museum: "For artefact collections",
};

export function buildingPurpose(name: string, q: QuestItem, game: Game) {
  if (game === "anno1800" && purposes[name]) return purposes[name];
  const good = iconGoodName(name, game);
  return good ? `For ${good}` : undefined;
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
  const lifestyle = taskLifestyles(game, taskBuildSteps(data, game), ledgers)(island, step?.good);
  const build = taskConstruction(q, island);
  const ship = building?.startsWith(SHIP_IN);
  const progress = ship && island && step ? importProgress(data,game,island,step) : undefined;
  const text = progress ? progress.title : build ? buildTitle(build.name, build.n, step?.newSilos) : growthTitle(q, island ? q.t.replace(/^[^:]+:\s*/, "") : q.t);
  const label = step?.newSilos ? "Record farms and silos" : ship ? "Bought from trader" : build && build.n > 1 ? `Record all ${build.n} as built` : building || unlockWhy(q) ? "Mark as built" :
    q.note?.startsWith(GROW_NOTE) ? "Mark milestone reached" :
    q.note?.startsWith(LEAVE_NOTE) ? "Clear residents" : "Done";
  const reason = step?.shared ? sharedSupply(step, game) : shortage ? `Residents need ${shortage.name}. Short by ${shortRate(shortage)} t/min.` :
    note(q).replace(/\. Use Add houses under Residents.*/, ".").replace(/ — tick to clear them\.$/, ".");
  return (
    <>
      <div aria-live="polite" aria-atomic="true" className="focusContent py-7 flex items-center gap-4">
        <GoodIcon name={progress?.site ? iconGoodName(progress.site.building, game)
          : build ? iconGoodName(build.name, game) ?? step?.good : step?.good ?? shortage?.name}
          game={game} size={44} />
        <div className="min-w-0 [overflow-wrap:anywhere]">
          {island && !progress?.site && <div className="text-sm font-semibold text-muted-foreground"><IslandName name={island} review={review} />
            {game === "anno1800" && isCapital(data, island) && " · Regional capital"}
            {data.islandSetups[island]?.hold && " · Maintenance"}
          </div>}
          <h3 className="my-1 text-2xl leading-tight">{text.charAt(0).toUpperCase() + text.slice(1)} <NeedBadge category={current.category} lifestyle={lifestyle} shownGood={current.blocked ? current.root : step?.root} /></h3>
          {progress && island && <BuildLocation island={island} progress={progress} />}
          {progress ? null : island && step ? <div>{taskPurpose(data, game, island, step, current.blocked ? current.root : undefined)}</div>
            : build && current.category===undefined && <div>{buildingPurpose(build.name, q, game)}</div>}
          <Collapsible key={q.t}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" aria-label={`More for ${q.t}`}><Fa icon={faEllipsis} /></Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="flex flex-col items-start gap-1">
              {island && building && step && <ExistingProduction island={island} building={building} count={step.count} />}
              {build && <ConstructionRequirement {...build} rows={ledgers[build.island]} />}
              {build && <BuildStaffing {...build} />}
              {progress?.site && island && step?.tpm && <SupplyPickup label="Other sources" island={island} good={step.good} rate={step.tpm} onBuy={()=>{setPicked(undefined); complete(i);}} />}
              {progress?.status && <small>{progress.status}</small>}
              {progress?.timing && <small>{progress.timing}</small>}
              {current.risk && <strong>Population at risk · {current.risk}</strong>}
              {current.restoring && <small>Restores an existing supply of {current.root}</small>}
              {reason && <div className="text-sm text-muted-foreground">{reason}</div>}
              {island && step && <TaskCalculation key={q.t} island={island} step={step} review={review} />}
            </CollapsibleContent>
          </Collapsible>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {progress?.site ? <RecordSupplyBuild site={progress.site} /> : ship && island && step?.tpm && game === "anno1800"
          ? <SupplyPickup island={island} good={step.good} rate={step.tpm} onBuy={()=>{setPicked(undefined); complete(i);}} />
          : <Button variant="primary" onClick={() => { setPicked(undefined); complete(i); }}>{label}</Button>}
        {queue.length > 1 && <Button variant="outline" onClick={() => setPicked(queue[(at + 1) % queue.length].q.id)}>
          Something else
        </Button>}
        {island && review && <Button variant="ghost" onClick={() => review(island)}>View island</Button>}
      </div>
    </>
  );
}
