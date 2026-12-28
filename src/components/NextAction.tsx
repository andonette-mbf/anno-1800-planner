"use client";

import { populationRisks, promotionStep, readyPromotion } from "@/lib/taskPriority";
import type { Game } from "@/lib/games";
import { IslandName } from "./IslandName";
import { useState } from "react";
import { BUILD_TASK_NOTE, SHIP_IN, type buildSteps, taskBuilding, taskIsle } from "@/lib/autotasks";
import { growthTitle } from "@/lib/objectives";
import { GROW_NOTE, LEAVE_NOTE, unlockWhy } from "@/lib/progression";
import { useCompanion, type CompanionData, type QuestItem } from "@/lib/store";
import { BuildStaffing, TaskCalculation, sharedSupply } from "./TaskCalculation";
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
    const rank = risk ? -1 : promotion ? 0.5 : shortage?.cat ?? (shortage ? 4 : 5);
    return { q, i, island, building, step, shortage, risk, rank, older: false };
  }).sort((a, b) => a.rank - b.rank);
  if ((rotate || fourthNewest) && !ranked[0]?.risk) {
    // The fifth turn alone can pass unnoticed. Once four later jobs have
    // overtaken a request, keep it visible even between rotation slots.
    const optional = ranked.filter(x => (x.shortage?.cat === 1 || x.shortage?.cat === 2) &&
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
  return ranked;
}

export function NextAction({ queue, note, review, complete }: {
  complete: (index: number) => void;
  queue: ReturnType<typeof residentFirst>;
  note: (q: QuestItem) => string;
  review?: (name: string) => void;
}) {
  const { game } = useCompanion();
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
          {build && <BuildStaffing {...build} />}
          {current.risk && <strong>Population at risk · {current.risk}</strong>}
          {current.older && <small>Giving an older supply task a turn</small>}
          {reason && <div className="text-sm text-muted-foreground">{reason}</div>}
          {island && step && <TaskCalculation key={q.t} island={island} step={step} review={review} />}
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
