"use client";

import React, { useRef } from "react";
import { BUILD_TASK_NOTE, SHIP_IN, type buildSteps, taskBuilding, taskIsle } from "@/lib/autotasks";
import { islandPaused } from "@/lib/islandSetup";
import { growthTitle } from "@/lib/objectives";
import { GROW_NOTE, LEAVE_NOTE, unlockWhy } from "@/lib/progression";
import { useCompanion, type CompanionData, type QuestItem } from "@/lib/store";
import { StaffingCheck, TaskCalculation } from "./TaskCalculation";
import { GoodIcon } from "./GoodIcon";
import { isShort, shortRate, savedLabelOf, type Ledgers } from "./trackerShared";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

type Ready = { q: QuestItem; i: number };
type Steps = ReturnType<typeof buildSteps>;

// Rank the end of the chain, not the factory's own output. A flour mill
// feeding a bread shortage is as urgent as the bakery. Keep queue order
// within a need band and retain the original index for every action.
export function residentFirst(ready: Ready[], data: CompanionData, steps: Steps, ledgers: Ledgers) {
  return ready.map(({ q, i }) => {
    const island = taskIsle(data, q);
    const building = q.note === BUILD_TASK_NOTE ? taskBuilding(q.t) : null;
    const step = island && building ? steps[island]?.[building] : undefined;
    const shortage = island && step ? ledgers[island]?.find(r =>
      r.name === step.root && (r.res ?? 0) > 0 && isShort(r)) : undefined;
    return { q, i, island, building, step, shortage };
  }).sort((a, b) => (a.shortage?.cat ?? (a.shortage ? 4 : 5)) - (b.shortage?.cat ?? (b.shortage ? 4 : 5)));
}

export function NextAction({ queue, picked, setPicked, note, review }: {
  queue: ReturnType<typeof residentFirst>;
  picked?: string;
  setPicked: (id?: string) => void;
  note: (q: QuestItem) => string;
  review?: (name: string) => void;
}) {
  const { game, toggleQuest } = useCompanion();
  const at = picked ? Math.max(0, queue.findIndex(x => x.q.id === picked)) : 0;
  const current = queue[at];
  if (!current) return null;
  const { q, i, island, building, step, shortage } = current;
  const ship = building?.startsWith(SHIP_IN);
  const text = growthTitle(q, island ? q.t.replace(/^[^:]+:\s*/, "") : q.t);
  const label = ship ? "Bought from trader" : building || unlockWhy(q) ? "Mark as built" :
    q.note?.startsWith(GROW_NOTE) ? "Update residents" :
    q.note?.startsWith(LEAVE_NOTE) ? "Clear residents" : "Done";
  const reason = shortage ? `Residents need ${shortage.name}. Short by ${shortRate(shortage)} t/min.` :
    note(q).replace(/^Tick to update residents\. /, "").replace(/ — tick to clear them\.$/, ".");
  return (
    <>
      <div aria-live="polite" aria-atomic="true" className="focusContent py-7 flex items-center gap-4">
        <GoodIcon name={shortage?.name ?? step?.good} game={game} size={44} />
        <div className="min-w-0 [overflow-wrap:anywhere]">
          {island && <div className="text-sm font-semibold text-muted-foreground">{island}</div>}
          <h3 className="my-1 text-2xl leading-tight">{text.charAt(0).toUpperCase() + text.slice(1)}</h3>
          {reason && <div className="text-sm text-muted-foreground">{reason}</div>}
          {island && step && <TaskCalculation key={q.t} island={island} step={step} review={review} />}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => { setPicked(undefined); toggleQuest(i, true); }}>{label}</Button>
        {queue.length > 1 && <Button variant="outline" onClick={() => setPicked(queue[(at + 1) % queue.length].q.id)}>
          Something else
        </Button>}
        {island && review && <Button variant="ghost" onClick={() => review(island)}>View island</Button>}
      </div>
    </>
  );
}

export function TaskHeading({ list, change }: { list: boolean; change: () => void }) {
  const { sync } = useCompanion();
  return (
    <div className="hd taskHeading">
      <h2>Tasks</h2>
      <div className="taskModes" role="group" aria-label="Task view">
        <Button variant="nav" aria-pressed={!list} onClick={() => list && change()}>One more thing</Button>
        <Button variant="nav" aria-pressed={list} onClick={() => !list && change()}>All tasks</Button>
      </div>
      <span className="muted text-xs">{savedLabelOf(sync)}</span>
    </div>
  );
}

export function OneMoreThing({ ready, steps, ledgers, note, showAll, review, waiting, draft, setDraft, picked, setPicked }: {
  draft: string;
  setDraft: (text: string) => void;
  picked?: string;
  setPicked: (id?: string) => void;
  ready: Ready[];
  steps: Steps;
  ledgers: Ledgers;
  note: (q: QuestItem) => string;
  showAll: () => void;
  review?: (name: string) => void;
  waiting: number;
}) {
  const { data, game, addQuest } = useCompanion();
  const summary = useRef<HTMLDetailsElement>(null);
  const queue = residentFirst(ready, data, steps, ledgers);
  const shortages = data.islands.flatMap(island => {
    if (islandPaused(data.islandSetups?.[island])) return [];
    return (ledgers[island] ?? []).filter(r => r.res && isShort(r)).map(row => ({ island, row }));
  }).sort((a, b) => (a.row.cat ?? 4) - (b.row.cat ?? 4));
  const islandCount = new Set(shortages.map(x => x.island)).size;

  function action() {
    if (!queue.length) return (
      <div className="focusContent">
        <h3 className="m-0 text-xl">{shortages.length ? "Check resident supply" : waiting ? "Waiting on other tasks" : "Nothing queued"}</h3>
        {!waiting && <StaffingCheck review={review} />}
        {shortages.length > 0 && <p>Review shortages below to see which islands need supplies.</p>}
      </div>
    );
    return <NextAction queue={queue} picked={picked} setPicked={setPicked} note={note} review={review} />;
  }

  return (
    <section className="card focusedTask" aria-label="One more thing">
      <TaskHeading list={false} change={showAll} />
      <div className="bd">
        {action()}
        {shortages.length > 0 && (
          <details ref={summary} className="mt-5 border-t border-solid border-x-0 border-b-0 border-(color:--line) pt-4 text-sm">
            <summary className="cursor-pointer font-medium">Supplies needed on {islandCount} {islandCount === 1 ? "island" : "islands"}</summary>
            {shortages.map(({ island, row }) => {
              const next = queue.find(x => x.island === island && x.shortage === row);
              return (
                <div key={JSON.stringify([island, row.name])} className="mt-3 flex flex-wrap items-center gap-2">
                  <GoodIcon name={row.name} game={game} size={22} />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere] sm:flex sm:justify-between sm:gap-2">
                    <span>{island} · <b>{row.name}</b></span>
                    <span className="block text-muted-foreground">{shortRate(row)} t/min short</span>
                  </span>
                  {next ? <Button variant="outline" aria-label={`Show task for ${row.name} on ${island}`}
                    onClick={() => {
                      setPicked(next.q.id);
                      if (summary.current) {
                        summary.current.open = false;
                        summary.current.querySelector("summary")?.focus();
                      }
                    }}>Show task</Button> :
                    review && <Button variant="outline" aria-label={`Review ${row.name} on ${island}`}
                      onClick={() => review(island)}>Review</Button>}
                </div>
              );
            })}
          </details>
        )}
        <form className="mt-5 flex gap-2" onSubmit={e => {
          e.preventDefault();
          if (draft.trim()) { addQuest(draft.trim()); setDraft(""); }
        }}>
          <Input aria-label="New task" placeholder="Remember something for later…" value={draft} onChange={e => setDraft(e.target.value)} />
          <Button variant="outline" type="submit" disabled={!draft.trim()}>Add</Button>
        </form>
      </div>
    </section>
  );
}
