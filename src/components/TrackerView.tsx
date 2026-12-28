"use client";
import React, { useState } from "react";
import { CalcState } from "@/lib/engine";
import { GAME_CONTENT } from "@/lib/games";
import { settledLedgers } from "@/lib/autotasks";
import { suggestTrades } from "@/lib/ledger";
import { routeBoard } from "@/lib/routes";
import { ShippingPlanner } from "./ShippingPlanner";
import { DECOMMISSIONED, DESTROYED, FleetCard, RouteBoardCard, TRADE_JOB } from "./FleetCard";
import { useCompanion } from "@/lib/store";
import { savedLabelOf } from "./trackerShared";
import { Overview } from "./Overview";
import { TasksTab } from "./TasksTab";
import { IslandsTab } from "./IslandsTab";
import { CultureTab } from "./CultureTab";

// The tracker's four tabs. Split into a file per tab for M14 stage 0 — this
// shell works out what they share (trade flows, the settled ledgers, the
// route board) once, and keeps every tab mounted so half-typed boxes survive
// a tab change.
export function TrackerView({
  calcState,
  section,
  go,
}: {
  calcState: CalcState;
  /** Which of the four the tab row is showing (build 84; Culture split out of
   *  Islands in build 101). Only the one asked for is drawn — and on the
   *  Calculator ("calc") none is: the tabs stay mounted, so their state
   *  survives, but nothing is drawn behind a hidden pane (build 213: it used
   *  to draw the whole Tasks page there, the slowest tab switch of all). */
  section: "overview" | "tasks" | "islands" | "culture" | "ships" | "calc";
  /** Switch tab — the island blocks link across to 🏛 Culture with it. */
  go?: (v: "calc" | "tasks" | "islands" | "culture" | "ships") => void;
}) {
  const { data, game, sync, saveId, setShip } = useCompanion();
  const islands = data.islands || [];
  // The island the Tasks list is filtered to — reported up by TasksTab so the
  // Islands tab can narrow its suggested trades to it.
  const [taskFilter, setTaskFilter] = useState<string | null>(null);
  // Trade flows (build 96): the links ticked on ledger rows, plus every ship
  // route whose from/to/cargo are all filled in — a recorded route already
  // says the same thing, so it links up without any extra bookkeeping.
  const flows = [
    ...(data.islandLinks || []),
    ...(data.ships || []).flatMap((s) =>
      s.from && s.to && s.cargo?.length
        ? s.cargo.map((g) => ({ good: g, from: s.from!, to: s.to! }))
        : []
    ),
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
  // quest list filtered to one island, only its arrivals/departures show.
  const suggestions = suggestTrades(allLedgers, flows);
  // The route board (build 133) — the same links and ships `flows` was built
  // from, read back as runs. Off the settled ledgers, so its tonnages ARE the
  // island rows' import/export chips rather than a second opinion.
  const routes = routeBoard({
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
  // Which ship the board asked the manifest to open, by stored position. Reset
  // once the manifest has taken it, so tapping the same hull twice works.
  const [focusIsland, setFocusIsland] = useState<string | null>(null);
  const [focusShip, setFocusShip] = useState<number | null>(null);
  const reviewIsland = (name: string) => {
    setFocusIsland(name);
    go?.("islands");
  };
  const savedLabel = savedLabelOf(sync);
  return (
    <div className="docwrap">
      {section === "overview" && go && (
        <Overview ledgers={allLedgers} fullLedgers={fullLedgers} routes={routes} go={go}
          review={reviewIsland} />
      )}
      <TasksTab active={section === "tasks"} allLedgers={allLedgers} onFilter={setTaskFilter} reviewIsland={go && reviewIsland} />
      <IslandsTab
        active={section === "islands"}
        calcState={calcState}
        go={go}
        focusIsland={focusIsland}
        onFocused={() => setFocusIsland(null)}
        taskFilter={taskFilter}
        allLedgers={allLedgers}
        fullLedgers={fullLedgers}
        suggestions={suggestions}
        routes={routes}
      />
      <CultureTab active={section === "culture"} />
      {section === "ships" && (
        <>
          <RouteBoardCard
            planner={<ShippingPlanner key={JSON.stringify([game, saveId])} board={routes} game={game} suggestions={suggestions} ledgers={allLedgers} />}
            board={routes}
            game={game}
            onShip={setFocusShip}
            onTime={(i, rt) => setShip(i, { rt })}
          />
          <FleetCard
            game={game}
            savedLabel={savedLabel}
            focus={focusShip}
            onFocused={() => setFocusShip(null)}
          />
        </>
      )}
    </div>
  );
}
