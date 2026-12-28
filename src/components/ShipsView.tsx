"use client";

import { useEffect, useRef, useState } from "react";
import { GAME_CONTENT } from "@/lib/games";
import type { LedgerRow, TradeSuggestion } from "@/lib/ledger";
import type { RouteBoard } from "@/lib/routes";
import { useCompanion } from "@/lib/store";
import { FleetCard, RouteBoardCard } from "./FleetCard";
import { ShippingPlanner } from "./ShippingPlanner";
import { Button } from "./ui/button";

type View = "fleet" | "routes" | "planner";

export function ShipsView({ board, suggestions, ledgers, savedLabel, reviewIsland }: {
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
  const [chosen, setView] = useState<View | null>(null);
  const view = chosen ?? (board.issues ? "routes" : "fleet");
  useEffect(() => {
    if (!chosen && (data.ships.length || board.legs.length)) setView(view);
  }, [chosen, view, data.ships.length, board.legs.length]);
  const [focus, setFocus] = useState<number | null>(null);
  const top = useRef<HTMLElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const navigate = (next: View) => {
    setView(next);
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: "nearest" }));
  };
  const openShip = (i: number) => {
    origin.current = document.activeElement as HTMLElement;
    setView("fleet");
    setFocus(i);
  };
  const back = () => {
    setView("routes");
    requestAnimationFrame(() => {
      const target = origin.current?.isConnected ? origin.current : top.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center" });
    });
  };
  const sections: [View, string][] = [
    ["fleet", "Fleet " + data.ships.length],
    ["routes", "Trade routes " + board.legs.length],
  ];
  if (shipHolds && slotTons) sections.push(["planner", "Cargo planner"]);
  return (
    <section className="shipsView">
      <nav aria-label="Ships" ref={top} tabIndex={-1}>
        {sections.map(([id, label]) => (
          <Button key={id} variant="nav" aria-current={view === id ? "location" : undefined}
            aria-pressed={view === id} onClick={() => navigate(id)}>{label}</Button>
        ))}
      </nav>
      {/* Keep filters, drafts and the route that opened an editor mounted. */}
      <div hidden={view !== "routes"}>
        <RouteBoardCard board={board} game={game} onShip={openShip}
          onTime={(i, rt) => setShip(i, { rt })} reviewIsland={reviewIsland}
          onFleet={() => navigate("fleet")} />
      </div>
      <div hidden={view !== "fleet"}>
        <FleetCard game={game} savedLabel={savedLabel} focus={focus}
          onFocused={() => setFocus(null)} onReturn={back} />
      </div>
      {shipHolds && slotTons && <div hidden={view !== "planner"}>
        <ShippingPlanner board={board} game={game} suggestions={suggestions} ledgers={ledgers} />
      </div>}
    </section>
  );
}
