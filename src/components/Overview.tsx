import { screenTitles } from "./screenTitles";
import { ExpansionComparison } from "./ExpansionComparison";
import { SupplyComparison } from "./SupplyComparison";
import { SupplyAlerts } from "./SupplyAlerts";
import { supplyAlerts, type RouteVisit } from "@/lib/supplyAlerts";
import { populationRisks } from "@/lib/taskPriority";
import { EmpireBalance } from "./EmpireBalance";
import { SurplusPanel } from "./SurplusPanel";
import { ResourcePlan } from "./ResourcePlan";
import { EmpireAdvisor } from "./EmpireAdvisor";
import { empireAdvice, isCapital, type Advice } from "@/lib/advisor";
import { GROW_NOTE, heldGrowth } from "@/lib/progression";
import { objectives, supplyCoverage } from "@/lib/objectives";
import { useState } from "react";
import { SaveDrop } from "./SaveDrop";
import { productionWaits } from "./TaskCalculation";
import { taskBuildSteps } from "@/lib/autotasks";
import { isShort, shortRate } from "./trackerShared";
import { supplySteps } from "./BuildList";
import { GAME_CONTENT } from "@/lib/games";
import { DATASETS } from "@/lib/dataset";
import { islandPaused } from "@/lib/islandSetup";
import { returnVisits } from "@/lib/returnVisits";
import type { LedgerRow, TradeSuggestion } from "@/lib/ledger";
import type { RouteBoard } from "@/lib/routes";
import { useCompanion } from "@/lib/store";
import { questIsland, taskAboveCap } from "./TasksTab";
import { NextAction, residentFirst } from "./NextAction";
import { useMilestonePrompt } from "./MilestonePrompt";
import { TaskFocus, type Focus } from "./TaskFocus";
import { Item, ItemActions, ItemContent, ItemGroup } from "./ui/item";
import { ScreenPanel, Disclosure, DisclosureTitle, PageHeader, PageStack } from "./ui/PageLayout";
import { Button } from "./ui/button";

export function Overview({ screen, home, focus, ledgers, fullLedgers, routes, suggestions, go, review, reviewRoute }: {
  screen?: import("./PlannerMenu").Screen | ""; home?:()=>void;
  suggestions: TradeSuggestion[];
  reviewRoute: (leg: RouteVisit)=>void;
  focus: Focus;
  review: (island: string, panel?: Advice["panel"]) => void;
  fullLedgers: Record<string, LedgerRow[]>;
  ledgers: Record<string, LedgerRow[]>;
  routes: RouteBoard;
  go: (view: "calc" | "islands" | "tasks" | "ships") => void;
}) {
  const { game, data, saveId } = useCompanion();
  const [showCoverage, setShowCoverage] = useState(false);
  const coverage = (screen==="coverage" || showCoverage) && supplyCoverage(data, game);
  const { islands, quests } = data;
  const steps = taskBuildSteps(data, game);
  const paused = (name: string) => islandPaused(data.islandSetups?.[name]);
  const waits = productionWaits(data,game,steps);
  const tasks = residentFirst(quests.map((q, i) => ({ q, i })).filter(({ q,i }) => !waits.has(i) && !q.done && !q.w && !heldGrowth(data, q) &&
    !paused(questIsland(q.t, islands) ?? "") && !taskAboveCap(data, steps, q)), data, steps, ledgers, game);
  const milestone = useMilestonePrompt();
  const matching = tasks.filter(focus.matches);
  const queue = tasks.filter(x => x.risk || focus.matches(x));
  const advice = game === "anno1800" ? empireAdvice(data, ledgers, routes) : [];
  const alerts = game === "anno1800" ? supplyAlerts(data,ledgers,routes,populationRisks(data,steps,ledgers))
    .filter(a=>a.kind!=="supply" || !waits.size || !Array.from(waits.values()).some(w=>w.island===a.island && w.good===a.row.name)) : [];
  const [stockView, viewStock] = useState({ good: "", island: "", visit: 0, saveId });
  const reviewStock = (good:string, island = "") => viewStock({good, island, visit:stockView.visit+1, saveId});
  const checks = game === "anno1800" ? returnVisits(data,ledgers,routes) : [];
  const [later, defer] = useState("");
  // Capital status breaks ties between routine growth goals only. Keep
  // resident-first chains, personal positions and the saved task order intact.
  const growth = queue.filter(x => x.q.note?.startsWith(GROW_NOTE) && x.rank === 5);
  if (game === "anno1800" && growth.length > 1 && !queue.some(x => x.chronological)) {
    const ordered = [...growth].sort((a,b) =>
      Number(!!b.island && isCapital(data,b.island)) - Number(!!a.island && isCapital(data,a.island)));
    const positions = growth.map(t => queue.indexOf(t));
    positions.forEach((at,i) => { queue[at] = ordered[i]; });
  }
  const first = queue[0];
  const top = advice[0];
  const token = JSON.stringify([saveId, top?.island, top?.title, top?.why]);
  // Personal tasks and urgent chain repairs keep their controls. A visit
  // can replace a routine growth prompt, never a player's explicit focus.
  const routine = first?.rank === 5 && !first.chronological && first.q.note?.startsWith(GROW_NOTE);
  const lead = !focus.value && later !== token && (!first || routine) ? top : undefined;
  // The detailed supply list already covers every resident gap and capacity
  // warning, including ones a single visit per island would hide.
  const visits = advice.filter(a => a.priority !== 0 &&
    !checks.some(c=>c.island === a.island && (c.leg ? c.leg === a.leg : c.good === a.stockGood)) &&
    !(a.leg && alerts.some(alert=>alert.kind === "route" && alert.leg === a.leg)) && a !== lead && (lead || a.island !== first?.island || !first?.step || a.ships));
  const showAdvice = (a: Advice, primary = false) => (
    <div key={a.island} className="flex flex-wrap items-center gap-3 py-2">
      <div className="min-w-0 flex-1 basis-56">
        <div className="text-sm font-semibold text-muted-foreground">
          {data.islandSetups[a.island]?.hold ? "Return to " : ""}{a.island}
          {isCapital(data, a.island) && " · Regional capital"}
        </div>
        <strong className={primary ? "text-lg" : "text-sm"}>{a.title}</strong>
        <p>{a.why}</p>
        {a.target && <p>Preview {a.target.good} at {a.target.tpm} t/min in Island purpose. Check staffing before committing.</p>}
      </div>
      <Button variant={primary ? "primary" : "outline"} onClick={() => {
        if (a.stockGood) reviewStock(a.stockGood);
        else if (a.leg) reviewRoute(a.leg);
        else if (a.ships) go("ships");
        else review(a.island, a.panel);
      }}>
        {a.stockGood ? "Review stock" : a.ships ? "Review route" : a.panel === "purpose" ? "Review purpose" : a.panel === "resources" ? "Review resources" : "Review " + a.island}
      </Button>
      {primary && !!queue.length && <Button variant="outline" onClick={() => defer(token)}>Show next task</Button>}
    </div>
  );
  const shortages = islands.map(name => ({
    name,
    goods: (ledgers[name] || []).filter(isShort),
    buildings: supplySteps(data, game, name,
      GAME_CONTENT[game].regionNum[data.islandRegions?.[name] || ""] || 0,
      fullLedgers[name] || []).reduce((total, step) => total + (step.silo ? 0 : step.count), 0),
  })).filter(row => row.goods.length).sort((a, b) => b.goods.length - a.goods.length);
  const count = (n: number, unit: string) => n + " " + unit + (n === 1 ? "" : "s");
  const fresh = !islands.length && !quests.length && !data.ships.length;

  const page = !islands.length && screen !== "import" || game !== "anno1800" && (screen==="advisor" || screen==="import") ? "" : screen;
  return (
    <PageStack className="overview">
      {page && home ? <><div><Button variant="ghost" onClick={home}>← Playthrough overview</Button></div><PageHeader title={screenTitles[page]}/></> : <PageHeader title="Playthrough overview"/>}
      {(!page || page==="import") && game === "anno1800" && <ScreenPanel page={page==="import"} id="goto-import" open={fresh} key={saveId} className="importFold" summary="Import game save or compare seeds"><SaveDrop key={saveId} /></ScreenPanel>}
      {page!=="import" && <ItemGroup className="card divide-y divide-neutral-300">
        {!page && (!!tasks.length || !!focus.value || !!lead) && (
          <Item className="flex-col items-stretch gap-3" aria-label="Next step">
            <div className="overviewHeading">
              <h3>Next step</h3>
              <Button variant="outline" onClick={() => go("tasks")}>Open tasks ({tasks.length})</Button>
            </div>
            {milestone.prompt(tasks, () => go("tasks"))}
            <TaskFocus focus={focus} count={matching.length} />
            {lead ? showAdvice(lead, true) : queue.length ? <NextAction ledgers={ledgers} key={JSON.stringify([game, saveId, focus.value, queue[0].rank < 0 && queue[0].q.t])} queue={queue} complete={milestone.complete}
              note={q => q.note || ""} review={review} /> : <p>No ready tasks for this focus. Choose another focus or clear it to see all suggestions.</p>}
          </Item>
        )}
        {(!page || page==="advisor") && game === "anno1800" && !!islands.length && <EmpireAdvisor page={!!page} key={saveId}>
          <SupplyAlerts alerts={alerts} tasks={tasks} ledgers={ledgers} fullLedgers={fullLedgers} review={review}
            routes={routes} suggestions={suggestions} reviewStock={reviewStock}
            reviewRoute={reviewRoute} complete={milestone.complete} />
          {!!checks.length && <section aria-label="Return visits" className="w-full text-sm">
            <h4>Where to check back</h4>
            {checks.map(({island,good,text,leg})=><div key={JSON.stringify([island,good,leg?.from])}
              className="flex flex-wrap items-center gap-2 border-t border-neutral-300 py-2">
              <div className="min-w-0 flex-1 basis-56">
                <strong>{island} · {good}</strong>
                <p>{text}</p>
              </div>
              {leg ? <Button variant="outline" onClick={()=>reviewRoute(leg)}>Review route</Button> :
                <Button variant="outline" onClick={()=>reviewStock(good,island)}>Review stock</Button>}
            </div>)}
          </section>}
          {visits.length > 0 && <div className="w-full" aria-label="Island visits">
            <strong>{first?.settling ? "After the first houses" : "Where to go next"}</strong>
            {visits.slice(0, 3).map(a => showAdvice(a))}
            {visits.length > 3 && <Disclosure><DisclosureTitle>More visits ({visits.length - 3})</DisclosureTitle>
              {visits.slice(3).map(a => showAdvice(a))}</Disclosure>}
          </div>}
          <EmpireBalance ledgers={ledgers} review={review} />
          <SupplyComparison ledgers={ledgers} full={fullLedgers} review={review} />
          <ExpansionComparison key={saveId} review={review} />
          <ResourcePlan review={review} />
          <SurplusPanel key={JSON.stringify([saveId, stockView.visit])} ledgers={ledgers} firstIsland={stockView.saveId === saveId ? stockView.island : undefined} initial={stockView.saveId === saveId ? stockView.good : undefined} />
        </EmpireAdvisor>}
        {game === "anno1800" && !islands.length && <EmpireAdvisor key={saveId}/> }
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
        {(!page || page==="supply") && !!islands.length && (
          <Item id="goto-supply" className="supplySummary flex-col items-stretch gap-3">
            <div className="overviewHeading">
              {!page && <h3>Island supply</h3>}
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
        {(!page || page==="coverage") && !!islands.length && DATASETS[game].hasCalc && <Item className="supplySummary flex-col items-stretch gap-3">
          {!page && <><h3>What’s left to explore</h3>
          {islands.map(name => {
            const next = objectives(data, game, name)[0];
            return next && <div key={name}>
              <Button variant="ghost" onClick={() => review(name)}>{name} · {next.title}</Button>
            </div>;
          })}
          </>}
          <ScreenPanel page={page==="coverage"} id="goto-coverage" onToggle={e => setShowCoverage(e.currentTarget.open)}
        summary={<>Goods without a recorded source</>}>
            {coverage && <>
              <p>{coverage.total - coverage.missing.length} of {coverage.total} producible goods have a source somewhere in your empire.
                Includes purchases and production at full staffing. Check shortages above for quantities.</p>
              <p>These are possibilities across the game, including later unlocks. They don’t add tasks.</p>
              {coverage.missing.map(([name, sources]) => <div key={name}>
                <b>{name}</b> · {[...sources].join(" or ")}
              </div>)}
            </>}
          </ScreenPanel>
        </Item>}
        {!page && !fresh && <>
          {!tasks.length && !lead && (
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
      </ItemGroup>}
    </PageStack>
  );
}
