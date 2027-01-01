"use client";
import React, { useState } from "react";
import type { RouteVisit } from "@/lib/supplyAlerts";
import { Button } from "./ui/button";
import type { IslandVisit } from "@/lib/advisor";
import { CalcState } from "@/lib/engine";
import { GAME_CONTENT, gameKey } from "@/lib/games";
import { UsagePage } from "./UsagePage";
import { GoodsTab } from "./GoodsTab";
import { settledLedgers } from "@/lib/autotasks";
import { projectedCargo, surplusTrades } from "@/lib/surplus";
import { suggestTrades } from "@/lib/ledger";
import { destination as distributionHub } from "@/lib/distribution";
import { shipFlows } from "@/lib/settlement";
import { routeBoard, routeCards } from "@/lib/routes";
import { DistributionView } from "./DistributionView";
import { JourneyChecks } from "./JourneyChecks";
import { PageStack, PageHeader } from "./ui/PageLayout";
import { JourneyPrompt } from "./JourneyPrompt";
import { ShipsView } from "./ShipsView";
import { DECOMMISSIONED, DESTROYED, TRADE_JOB } from "./FleetCard";
import { useCompanion } from "@/lib/store";
import { savedLabelOf } from "./trackerShared";
import { useTaskFocus } from "./TaskFocus";
import { Overview } from "./Overview";
import { TasksTab } from "./TasksTab";
import { IslandsTab } from "./IslandsTab";
import { CultureTab } from "./CultureTab";

// The tracker's four tabs. Split into a file per tab for M14 stage 0 — this
// shell works out what they share (trade flows, the settled ledgers, the
// route board) once, and keeps every tab mounted so half-typed boxes survive
// a tab change.
export function TrackerView({
  renamedShip,destination,islandDetail,screen,selectDestination,jump,onJump,onWorkingIsland,
  calcState,
  section,
  go,
}: {
  renamedShip?: (idx:number,name:string)=>void;
  destination?: Partial<import("./PlannerMenu").Jump>;
  islandDetail?: string;
  screen?:import("./PlannerMenu").Screen | "";
  selectDestination?:(target:import("./PlannerMenu").Target)=>void;
  jump?:import("./PlannerMenu").Jump; onJump?:()=>void;
  onWorkingIsland?: (name: string) => void;
  calcState: CalcState;
  section: "goods" | "distribution" | "overview" | "tasks" | "islands" | "culture" | "ships" | "calc";
  /** Switch tab — the island blocks link across to 🏛 Culture with it. */
  go?: (v: "calc" | "tasks" | "islands" | "culture" | "ships") => void;
}) {
  const { data, game, sync, saveId } = useCompanion();
  const focus = useTaskFocus();
  const islands = data.islands || [];
  const selectionKey = gameKey(game, "anno_working_island_" + saveId);
  const [selection, select] = useState({ key: "", id: "" });
  React.useLayoutEffect(() => {
    try { select({ key: selectionKey, id: localStorage.getItem(selectionKey) || "" }); } catch {}
  }, [selectionKey]);
  const islandId = (name: string) => data.islandSetups?.[name]?.id || name;
  const selected = selection.key === selectionKey && islands.find(n => islandId(n) === selection.id);
  const working = selected || (islands.length === 1 ? islands[0] : "");
  React.useEffect(() => onWorkingIsland?.(working), [working, onWorkingIsland]);
  const choose = (name: string) => {
    const id = islandId(name);
    select({ key: selectionKey, id });
    try { localStorage.setItem(selectionKey, id); } catch {}
  };
  // A history visit also restores the island used by shortcuts and Quick Add.
  React.useLayoutEffect(() => {
    if (islandDetail && islandDetail !== working) choose(islandDetail);
  }, [islandDetail, working, selectionKey]);
  const [masterVisit, setMasterVisit] = useState(0);
  // Trade flows (build 96): the links ticked on ledger rows, plus every ship
  // route whose from/to/cargo are all filled in — a recorded route already
  // says the same thing, so it links up without any extra bookkeeping.
  const flows = [
    ...(data.islandLinks || []),
    ...(data.ships || []).flatMap(shipFlows),
  ];
  // Every island's ledger at once, because trade moves goods BETWEEN them:
  // an export subtracts from its source's surplus and lands on its
  // destination, so no island's rows can be finished in isolation.
  // (Shared with the automatic build tasks since build 144 — autotasks.ts.)
  const allLedgers = settledLedgers(data, game);
  // Build 180: what the island would make fully staffed — build advice is
  // priced on this, so a worker shortage asks for houses, not more farms.
  const fullLedgers = settledLedgers(data, game, true);
  // M9 — suggested trade flows: pair one island's leftover with another's
  // shortfall, on the POST-trade ledgers, so accepted links and ship routes
  // are already subtracted and a spent surplus isn't offered twice. With the
  // selected island open, only its arrivals/departures show.
  const suggestions = game === "anno1800" ? surplusTrades(data, allLedgers, flows) : suggestTrades(allLedgers, flows);
  const taskRoutes = game === "anno1800" ? projectedCargo(data, allLedgers, suggestions) : suggestions;
  // The route board (build 133) — the same links and ships `flows` was built
  // from, read back as runs. Off the settled ledgers, so its tonnages ARE the
  // island rows' import/export chips rather than a second opinion.
  const routes = routeBoard({
    setups: data.islandSetups,
    hubFor:game==="anno1800" ? good=>{
      const plan=data.goodsPlans?.[good];
      if (plan?.hubId && (plan.action==="Store" || plan.action==="Sell"))
        return data.islands.find(n=>data.islandSetups[n]?.id===plan.hubId);
      return distributionHub(data,good);
    } : undefined,
    links: data.islandLinks || [],
    ships: data.ships || [],
    islands,
    ledgers: allLedgers,
    holds: GAME_CONTENT[game].shipHolds,
    slotTons: GAME_CONTENT[game].slotTons,
    upkeeps: GAME_CONTENT[game].shipUpkeep,
    tradeJob: TRADE_JOB,
    gone: [DESTROYED, DECOMMISSIONED],
  });
  const [routeVisit, visitRoute] = useState<{ key: string; leg: RouteVisit }>();
  const [focusIsland, setFocusIsland] = useState<IslandVisit | null>(null);
  const [cultureTarget, setCultureTarget] = useState({ name: "", visit: 0 });
  const reviewIsland = (name: string, panel?: IslandVisit["panel"]) => {
    if (selectDestination) return selectDestination({view:"islands",island:{name,panel}});
    setFocusIsland({ name, panel });
    go?.("islands");
  };
  const reviewRoute = (route:RouteVisit) => {
    if (selectDestination) return selectDestination({view:"ships",route:{from:route.from,to:route.to},ship:route.ship});
    visitRoute({key:selectionKey,leg:route});
    go?.("ships");
  };
  const collections = (name:string) => {
    if (selectDestination) return selectDestination({view:"culture",collection:name});
    setCultureTarget(t => ({ name, visit: t.visit + 1 }));
    go?.("culture");
  };
  // Standalone tracker embeds omit screen and retain the combined layout.
  // History restores a screen without replaying a menu action.
  React.useLayoutEffect(()=>{
    if (!screen) return;
    const node=document.getElementById(section==="tasks" ? screen : "goto-"+screen);
    if (node?.tagName==="DETAILS") (node as HTMLDetailsElement).open=true;
    if (screen==="journeys") {
      const prompt=document.querySelector<HTMLDetailsElement>("details[aria-label='Journey times']");
      if (prompt) prompt.open=true;
    }
  },[screen,section,selectionKey,jump,islands.length,routes.legs.length]);
  React.useEffect(()=>{
    if (!jump || section!==jump.view) return;
    if (jump.allTasks) setMasterVisit(v => v + 1);
    if (jump.island) setFocusIsland(jump.island);

    if (jump.anchor && !screen) {
      const node=document.getElementById(section==="tasks" ? jump.anchor : "goto-"+jump.anchor);
      if (node?.tagName==="DETAILS") (node as HTMLDetailsElement).open=true;
      const focus=node?.tagName==="DETAILS" ? node.querySelector<HTMLElement>("summary") : node;
      if (focus) {
        if (focus.tabIndex<0) focus.tabIndex=-1;
        focus.focus({preventScroll:true});
        focus.scrollIntoView({block:"start"});
      }
    }
    onJump?.();
  },[jump,screen,section,selectionKey,onJump]);
  const journeys = section==="ships" && game==="anno1800" && screen==="journeys";
  const savedLabel = savedLabelOf(sync);
  return (
    <PageStack>
      {journeys && <>
        {selectDestination && <div><Button variant="ghost" onClick={()=>selectDestination({view:"ships",panel:"routes"})}>← Trade routes</Button></div>}
        <PageHeader title="Journey times and route checks"/>
      </>}
      {game === "anno1800" && (journeys || screen===undefined && (section==="ships" || section==="distribution")) &&
        <>
          <JourneyPrompt key={"journeys-"+selectionKey} board={routes} ledgers={allLedgers} />
          {(journeys || screen===undefined) && <JourneyChecks board={routes} ledgers={allLedgers} />}
        </>}
      {section === "goods" && game === "anno1800" && (screen==="usage"
        ? <UsagePage key={selectionKey} ledgers={allLedgers} island={working || islands[0]} choose={choose} />
        : <GoodsTab key={selectionKey} ledgers={allLedgers} destination={jump?.anchor} />)}
      {section === "overview" && go && (
        <Overview screen={screen} home={selectDestination && (()=>selectDestination({view:"overview"}))} focus={focus} ledgers={allLedgers} fullLedgers={fullLedgers} routes={routes} suggestions={suggestions}
          go={view => { if (view === "ships" && selectDestination) return selectDestination({view:"ships",panel:"routes"}); if (view === "tasks") setMasterVisit(v => v + 1); go(view); }}
          review={reviewIsland} reviewRoute={reviewRoute} />
      )}
      {section === "distribution" && game === "anno1800" && <DistributionView screen={screen} selectDestination={selectDestination} board={screen==="" ? {...routes,legs:routeCards(routes)} : routes} key={selectionKey}
        review={go && reviewRoute}
        ledgers={allLedgers} full={fullLedgers} suggestions={suggestions} working={working} />}
      {section==="tasks" && screen==="taskpop" && !islands.length && <p>Add an island to record residents.</p>}
      <TasksTab routeBoard={routes} screen={screen} menuTool={destination?.taskTool ?? jump?.taskTool} taskIsland={destination?.taskIsland} selectDestination={selectDestination} suggestions={taskRoutes} working={working} choose={choose} focus={focus} active={section === "tasks"} allLedgers={allLedgers} masterVisit={masterVisit} reviewIsland={go && reviewIsland} />
      <IslandsTab detail={islandDetail} visitIsland={selectDestination && reviewIsland} addFromMenu={destination?.addIsland}
        createIsland={selectDestination && (()=>selectDestination({view:"islands",addIsland:true}))}
        importSave={selectDestination && (()=>selectDestination({view:"overview",anchor:"import"}))}
        openUsage={game==="anno1800" && selectDestination ? name=>{
          choose(name);
          selectDestination({view:"goods",anchor:"usage"});
        } : undefined}
        working={working} choose={choose}
        active={section === "islands"}
        calcState={calcState}
        go={go}
        openCulture={collections}
        focusIsland={focusIsland}
        onFocused={() => setFocusIsland(null)}
        focus={focus}
        openMaster={() => { setMasterVisit(v => v + 1); go?.("tasks"); }}
        allLedgers={allLedgers}
        fullLedgers={fullLedgers}
        taskRoutes={taskRoutes}
        suggestions={suggestions}
        routes={routes}
      />
      <CultureTab key={JSON.stringify([game, saveId, destination?.collection, cultureTarget.visit])} active={section === "culture"}
        selectIsland={selectDestination && collections} initialIsland={destination?.collection ?? cultureTarget.name} reviewIsland={go && reviewIsland} openIslands={() => go?.("islands")} />
      <ShipWorkspace key={JSON.stringify([game, saveId])} active={section === "ships" && !journeys}>
        <ShipsView renamedShip={renamedShip} destination={section==="ships" ? destination : undefined} selectDestination={selectDestination} jump={journeys ? undefined : jump} board={routes} suggestions={suggestions} ledgers={allLedgers}
          visit={section === "ships" && routeVisit?.key === selectionKey ? routeVisit.leg : undefined}
          onVisited={()=>visitRoute(undefined)}
          savedLabel={savedLabel} reviewIsland={go && reviewIsland} />
      </ShipWorkspace>
    </PageStack>
  );
}

// Mount on first visit. Keep the cargo draft, route filters and editor when
// checking an island and coming back. A different save starts a new workspace.
function ShipWorkspace({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [visited, setVisited] = useState(active);
  React.useEffect(() => {
    if (active) setVisited(true);
  }, [active]);
  return active || visited ? <div hidden={!active}>{children}</div> : null;
}
