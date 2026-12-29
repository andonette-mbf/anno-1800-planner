import { EmpireAdvisor } from "./EmpireAdvisor";
import { heldGrowth } from "@/lib/progression";
import { objectives, supplyCoverage } from "@/lib/objectives";
import { useState } from "react";
import { SaveDrop } from "./SaveDrop";
import { taskBuildSteps } from "@/lib/autotasks";
import { isShort, shortRate } from "./trackerShared";
import { supplySteps } from "./BuildList";
import { GAME_CONTENT } from "@/lib/games";
import { DATASETS } from "@/lib/dataset";
import { islandPaused } from "@/lib/islandSetup";
import type { LedgerRow } from "@/lib/ledger";
import type { RouteBoard } from "@/lib/routes";
import { useCompanion } from "@/lib/store";
import { questIsland, taskAboveCap } from "./TasksTab";
import { NextAction, residentFirst } from "./NextAction";
import { useMilestonePrompt } from "./MilestonePrompt";
import { TaskFocus, type Focus } from "./TaskFocus";
import { Item, ItemActions, ItemContent, ItemGroup } from "./ui/item";
import { Button } from "./ui/button";

export function Overview({ focus, ledgers, fullLedgers, routes, go, review }: {
  focus: Focus;
  review: (island: string) => void;
  fullLedgers: Record<string, LedgerRow[]>;
  ledgers: Record<string, LedgerRow[]>;
  routes: RouteBoard;
  go: (view: "calc" | "islands" | "tasks" | "ships") => void;
}) {
  const { game, data, saveId } = useCompanion();
  const [showCoverage, setShowCoverage] = useState(false);
  const coverage = showCoverage && supplyCoverage(data, game);
  const { islands, quests } = data;
  const steps = taskBuildSteps(data, game);
  const paused = (name: string) => islandPaused(data.islandSetups?.[name]);
  const tasks = residentFirst(quests.map((q, i) => ({ q, i })).filter(({ q }) => !q.done && !q.w && !heldGrowth(data, q) &&
    !paused(questIsland(q.t, islands) ?? "") && !taskAboveCap(data, steps, q)), data, steps, ledgers, game);
  const milestone = useMilestonePrompt();
  const matching = tasks.filter(focus.matches);
  const queue = tasks.filter(x => x.rank < 0 || focus.matches(x));
  const shortages = islands.map(name => ({
    name,
    goods: (ledgers[name] || []).filter(isShort),
    buildings: supplySteps(data, game, name,
      GAME_CONTENT[game].regionNum[data.islandRegions?.[name] || ""] || 0,
      fullLedgers[name] || []).reduce((total, step) => total + (step.silo ? 0 : step.count), 0),
  })).filter(row => row.goods.length).sort((a, b) => b.goods.length - a.goods.length);
  const count = (n: number, unit: string) => n + " " + unit + (n === 1 ? "" : "s");
  const fresh = !islands.length && !quests.length && !data.ships.length;

  return (
    <div className="overview">
      <h2>Playthrough overview</h2>
      {game === "anno1800" && <SaveDrop key={saveId} />}
      <ItemGroup className="card divide-y divide-neutral-300">
        {(!!tasks.length || !!focus.value) && (
          <Item className="supplySummary flex-col items-stretch gap-3" aria-label="Next step">
            <div className="overviewHeading">
              <h3>Next step</h3>
              <Button variant="outline" onClick={() => go("tasks")}>Open tasks ({tasks.length})</Button>
            </div>
            {milestone.prompt(tasks, () => go("tasks"))}
            <TaskFocus focus={focus} count={matching.length} />
            {queue.length ? <NextAction ledgers={ledgers} key={JSON.stringify([game, saveId, focus.value, queue[0].rank < 0 && queue[0].q.t])} queue={queue} complete={milestone.complete}
              note={q => q.note || ""} review={review} /> : <p>No ready tasks for this focus. Choose another focus or clear it to see all suggestions.</p>}
          </Item>
        )}
        {game === "anno1800" && !!islands.length && <EmpireAdvisor key={saveId} />}
        {!islands.length && (
          <Item>
            <ItemContent className="basis-64">
              <h3>Track an island</h3>
              <p>Record your residents and buildings to see shortages and what to build next.</p>
            </ItemContent>
            <ItemActions>
              <Button variant="primary" onClick={() => go("islands")}>Add your first island</Button>
            </ItemActions>
          </Item>
        )}
        {fresh && DATASETS[game].hasCalc && (
          <Item>
            <ItemContent className="basis-64">
              <h3>Plan production</h3>
              <p>Choose a good or population target to calculate a production chain. No island required.</p>
            </ItemContent>
            <ItemActions>
              <Button variant="outline" onClick={() => go("calc")}>Open calculator</Button>
            </ItemActions>
          </Item>
        )}
        {!!islands.length && (
          <Item className="supplySummary flex-col items-stretch gap-3">
            <div className="overviewHeading">
              <h3>Island supply</h3>
              <Button variant="outline" onClick={() => go("islands")}>Review islands</Button>
            </div>
            <p>{shortages.length
              ? count(shortages.length, "island") + " with shortages after trade"
              : `No shortages recorded across ${count(islands.length, "island")}. Check residents and buildings in Islands.`}</p>
            {shortages.map(({ name, goods, buildings }) => (
              <div key={name} className="supplyRow">
                <Button className="font-bold underline underline-offset-4" aria-label={`Review shortages on ${name}`}
                  onClick={() => review(name)}>{name}{paused(name) && " · Tasks paused"}</Button>
                <span>{count(goods.length, "good")} short{buildings > 0 && ` · ${count(buildings, "building")} suggested`}</span>
                <div>{goods.map(r => <span key={r.name}>{r.name} <b>{shortRate(r)} t/min short</b></span>)}</div>
              </div>
            ))}
          </Item>
        )}
        {!!islands.length && DATASETS[game].hasCalc && <Item className="supplySummary flex-col items-stretch gap-3">
          <h3>What’s left to explore</h3>
          {islands.map(name => {
            const next = objectives(data, game, name)[0];
            return next && <div key={name}>
              <Button variant="ghost" onClick={() => review(name)}>{name} · {next.title}</Button>
            </div>;
          })}
          <details onToggle={e => setShowCoverage(e.currentTarget.open)}>
            <summary className="cursor-pointer">Goods without a recorded source</summary>
            {coverage && <>
              <p>{coverage.total - coverage.missing.length} of {coverage.total} producible goods have a source somewhere in your empire.
                Includes purchases and production at full staffing. Check shortages above for quantities.</p>
              <p>These are possibilities across the game, including later unlocks. They don’t add tasks.</p>
              {coverage.missing.map(([name, sources]) => <div key={name}>
                <b>{name}</b> · {[...sources].join(" or ")}
              </div>)}
            </>}
          </details>
        </Item>}
        {!fresh && <>
          {!tasks.length && (
            <Item>
              <ItemContent className="basis-64">
                <h3>No ready tasks</h3>
                <p>Review paused islands, waiting tasks and upcoming unlocks.</p>
              </ItemContent>
              <ItemActions>
                <Button variant="outline" onClick={() => go("tasks")}>Open tasks</Button>
              </ItemActions>
            </Item>
          )}
          <Item>
            <ItemContent className="basis-64">
              <h3>{count(routes.legs.length, "trade route")}</h3>
              <p>{routes.issues ? count(routes.issues, "issue") + " to review" :
                routes.legs.length ? "No route issues flagged." : "Assign ships and move spare goods between islands."}</p>
            </ItemContent>
            <ItemActions>
              <Button variant="outline" onClick={() => go("ships")}>Open trade &amp; ships</Button>
            </ItemActions>
          </Item>
        </>}
      </ItemGroup>
    </div>
  );
}
