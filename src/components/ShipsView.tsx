"use client";

import { PageHeader, PageStack, DisclosurePanel, DisclosureTitle } from "./ui/PageLayout";
import { useEffect, useRef, useState } from "react";
import { GAME_CONTENT } from "@/lib/games";
import type { LedgerRow, TradeSuggestion } from "@/lib/ledger";
import type { RouteVisit } from "@/lib/supplyAlerts";
import type { RouteBoard } from "@/lib/routes";
import { useCompanion } from "@/lib/store";
import { FleetCard, RouteBoardCard } from "./FleetCard";
import { TradeReadings } from "./TradeReadings";
import { CentralDistribution, DistributionSwitch } from "./CentralDistribution";
import { CircuitPlanner } from "./CircuitPlanner";
import { ShippingPlanner } from "./ShippingPlanner";
import { Button } from "./ui/button";

export type ShipView = "optimiser" | "fleet" | "routes" | "planner" | "setup" | "circuits";

// The board groups deliveries by island pair. Keep the original itineraries
// available too, including NPC stops that have no player ledger.
function ImportedRoutes({ open }: { open: (index: number) => void }) {
  const { data } = useCompanion();
  const runs = new Map<string, { ships: number[]; cargo: Set<string> }>();
  function run(title: string) {
    if (!runs.has(title)) runs.set(title, { ships: [], cargo: new Set() });
    return runs.get(title)!;
  }
  data.ships.forEach((s, i) => {
    if (!s.a7sRoute) return;
    const row = run(s.a7sRoute);
    row.ships.push(i);
    for (const good of s.cargo ?? []) row.cargo.add(good);
  });
  for (const l of data.islandLinks) {
    if (!l.a7sVia) continue;
    const { title } = l.a7sVia;
    run(title).cargo.add(l.good);
  }
  if (!runs.size) return null;
  return (
    <DisclosurePanel className="[overflow-wrap:anywhere]">
      <DisclosureTitle className="cursor-pointer font-semibold">Routes from the last save ({runs.size})</DisclosureTitle>
      <p>Recent averages use up to five intervals between completed trades at the same port.
        Empty stops can go unrecorded. Timings include delays, and the longer average keeps up to 20 intervals.
        Delivery rates show what arrived at your islands. The ledger still plans from supply and demand.</p>
      {Array.from(runs, ([title, row]) => (
        <div key={title} className="mb-3">
          <b>{title}</b>
          <div className="flex flex-wrap items-center gap-2">
            {row.ships.map(i => <Button key={i} variant="outline" onClick={() => open(i)}>{data.ships[i].name}</Button>)}
            {!row.ships.length && (data.islandLinks.some(l => l.a7sVia?.title === title && l.a7sVia.carrier === "Charter") ? "Charter" : "In transit")}
            <span>{Array.from(row.cargo).join(", ")}</span>
          </div>
          {row.ships.map(i => {
            const { name, rt, observed } = data.ships[i];
            if (observed?.shared && row.ships.find(j => data.ships[j].observed?.signature === observed.signature) !== i)
              return null;
            return <div key={i}>
              {row.ships.length > 1 && <b>{observed?.shared ? data.ships[i].type : name}</b>}
              <TradeReadings sample={observed} manual={rt} />
            </div>;
          })}
          {!row.ships.length && <TradeReadings sample={data.islandLinks.find(l => l.a7sVia?.title === title)?.a7sVia?.observed} />}
        </div>
      ))}
    </DisclosurePanel>
  );
}

export function ShipsView({ renamedShip, destination, selectDestination, jump, board, suggestions, ledgers, savedLabel, reviewIsland, visit, onVisited }: {
  renamedShip?: (idx:number,name:string)=>void;
  destination?: Partial<import("./PlannerMenu").Jump>;
  selectDestination?: (target:import("./PlannerMenu").Jump)=>void;
  jump?: import("./PlannerMenu").Jump;
  visit?: RouteVisit;
  onVisited?: () => void;
  board: RouteBoard;
  suggestions: TradeSuggestion[];
  ledgers: Record<string, LedgerRow[]>;
  savedLabel: string;
  reviewIsland?: (name: string) => void;
}) {
  const { game, data, setShip } = useCompanion();
  const { shipHolds, slotTons } = GAME_CONTENT[game];
  // A saved Ships page can mount before local storage is read. Pick the
  // opening view once data arrives, then stay put as edits resolve issues.
  const [chosen, setView] = useState<ShipView | null>(null);
  const route = destination?.route;
  const ship = destination?.ship;
  // Never apply a stale history entry to a different ship after a deletion or import.
  const editor = ship && data.ships.findIndex(s=>s.name===ship.name);
  const editing = editor != null && editor >= 0 ? editor : null;
  const port = (name:string)=>name.trim().toLowerCase();
  const leg = route && board.legs.find(l=>port(l.from)===port(route.from) && port(l.to)===port(route.to));
  const view = selectDestination
    ? editing != null ? "fleet" : route ? "routes" : destination?.panel ?? "fleet"
    : visit ? "routes" : chosen ?? (board.issues ? "routes" : "fleet");
  useEffect(() => {
    // An incoming ship visit selects its own editor, including on first mount.
    if (!selectDestination && !visit && !chosen && (data.ships.length || board.legs.length)) setView(view);
  }, [visit, chosen, view, data.ships.length, board.legs.length]);
  const [focus, setFocus] = useState<number | null>(null);
  const top = useRef<HTMLElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const navigate = (next: ShipView) => {
    if (selectDestination) return selectDestination({view:"ships",panel:next});
    setView(next);
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: "nearest" }));
  };
  const openShip = (i: number) => {
    if (selectDestination) return selectDestination({view:"ships",panel:view,route,ship:{idx:i,name:data.ships[i].name}});
    origin.current = document.activeElement as HTMLElement;
    setView("fleet");
    setFocus(i);
  };
  const finishVisit = () => {
    const ship = visit?.ship;
    const run = board.legs.find(l=>l.from === visit?.from && l.to === visit.to);
    if (ship && run?.ships.some(s=>s.idx === ship.idx && s.name === ship.name)) openShip(ship.idx);
    else setView("routes");
    onVisited?.();
  };
  const back = () => {
    setView("routes");
    requestAnimationFrame(() => {
      const target = origin.current?.isConnected ? origin.current : top.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center" });
    });
  };
  useEffect(()=>{
    if (jump?.panel) {
      setView(jump.panel);
      if (!jump.anchor) top.current?.focus({preventScroll:true});
    }
  },[jump]);
  const sections: [ShipView, string][] = [
    ["fleet", "Fleet " + data.ships.length],
    ["routes", "Trade routes " + board.legs.length],
  ];
  if (game === "anno1800") sections.unshift(["optimiser","Shipping Optimiser"]);
  if (shipHolds && slotTons) sections.push(["setup", "Route setup"], ["planner", "Cargo planner"]);
  if (game === "anno1800") sections.push(["circuits", "Distribution circuits"]);
  return (
    <PageStack className="shipsView">
      {game === "anno1800" && !selectDestination && view!=="circuits" && <DistributionSwitch />}
      <nav aria-label="Ships" ref={top} tabIndex={-1}>
        {sections.map(([id, label]) => (
          <Button key={id} variant="nav" aria-current={view === id ? "location" : undefined}
            aria-pressed={view === id} onClick={() => navigate(id)}>{label}</Button>
        ))}
      </nav>
      {game === "anno1800" && view === "circuits" && <>
        <PageHeader title="Distribution circuits"/>
        <DistributionSwitch/>
        <CentralDistribution ledgers={ledgers} suggestions={suggestions} />
        <CircuitPlanner ledgers={ledgers} />
      </>}
      {/* Keep filters, drafts and the route that opened an editor mounted. */}
      <div hidden={view !== "routes"}>
        {!leg && <ImportedRoutes open={openShip} />}
        <RouteBoardCard detail={leg} openRoute={selectDestination && (route=>selectDestination({view:"ships",route}))}
          onAll={()=>navigate("routes")} ledgers={ledgers} visit={visit} onVisited={finishVisit} board={board} game={game} onShip={openShip}
          onTime={(i, rt) => setShip(i, { rt })} reviewIsland={reviewIsland}
          onFleet={() => navigate("fleet")} />
      </div>
      <div hidden={view !== "fleet"}>
        <FleetCard renamedShip={renamedShip} selected={selectDestination ? editing : undefined} onEdit={selectDestination && openShip}
          closeEditor={selectDestination && (()=>history.back())}
          game={game} savedLabel={savedLabel} focus={focus}
          onFocused={() => setFocus(null)} onReturn={back} />
      </div>
      {shipHolds && slotTons && (
        <ShippingPlanner optimiser={view==="optimiser"} active={view === "optimiser" || view === "planner" || view === "setup"} setup={view === "setup"}
          onSetup={() => navigate("setup")} board={board} game={game} suggestions={suggestions} ledgers={ledgers} />
      )}
    </PageStack>
  );
}
