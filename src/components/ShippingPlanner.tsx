import { useState } from "react";
import { fmt } from "@/lib/data";
import { GAME_CONTENT, gameKey, type Game } from "@/lib/games";
import type { LedgerRow, TradeSuggestion } from "@/lib/ledger";
import type { RouteBoard } from "@/lib/routes";
import { shippingPlan } from "@/lib/shipping";
import { useCompanion } from "@/lib/store";
import { GoodIcon } from "./GoodIcon";
import { Input } from "./ui/input";
import { Dropdown } from "./ui/Dropdown";

interface Preview {
  hub: string;
  type: string;
  estimates: Record<string, string>;
}

function readPreview(key: string): Preview {
  const empty = { hub: "", type: "Cargo Ship", estimates: {} };
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "null");
    if (!raw || typeof raw.hub !== "string" || typeof raw.type !== "string") return empty;
    const estimates = Object.fromEntries(Object.entries(raw.estimates || {})
      .filter((pair): pair is [string, string] => typeof pair[1] === "string"));
    return { hub: raw.hub, type: raw.type, estimates };
  } catch {
    return empty;
  }
}

export function ShippingPlanner({ game, board, suggestions, ledgers }: {
  game: Game;
  board: RouteBoard;
  suggestions: TradeSuggestion[];
  ledgers: Record<string, LedgerRow[]>;
}) {
  const { data, saveId } = useCompanion();
  const { shipHolds: holds, shipUpkeep, slotTons: tons } = GAME_CONTENT[game];
  const key = gameKey(game, "anno_cargo_preview_" + saveId);
  const [preview, setPreview] = useState(() => readPreview(key));
  const [failed, setFailed] = useState(false);
  const change = (patch: Partial<Preview>) => {
    const next = { ...preview, ...patch };
    setPreview(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  if (!holds || !tons) return null;
  const { hub, estimates } = preview;
  const type = Object.hasOwn(holds, preview.type) ? preview.type : "Cargo Ship";
  const via = data.islands.includes(hub) ? hub : "";
  const { plans, missing } = shippingPlan({
    board, suggestions, ledgers, fleet: data.ships, holds, tons, upkeep: shipUpkeep,
    hub: via, extraType: type, estimates,
  });
  const loads = plans.flatMap(p => p.loads);
  const extra = loads.filter(l => l.kind === "extra").reduce((n, l) => n + l.count, 0);
  const idle = loads.filter(l => l.kind === "idle").length;
  const ready = plans.filter(p => p.loads.length && !p.needsEstimate).length;
  return (
    <section className="shipPlanner">
      <header><strong>Cargo planner</strong> <span>{plans.length} {plans.length === 1 ? "run" : "runs"} · {ready} sized</span></header>
      <p>Preview existing shipments plus new matches between island surpluses and shortages.
        Changes here leave your routes and ships untouched.</p>
      <div className="shippingTools">
        <div>New shipments
          <Dropdown value={via} onChange={hub => change({ hub })} ariaLabel="Distribution hub"
            options={[{ value: "", label: "Direct routes" }, ...data.islands.map(value =>
              ({ value, label: `Via ${value}` }))]} />
        </div>
        <div>Extra ship type
          <Dropdown value={type} onChange={type => change({ type })} ariaLabel="Extra ship type"
            options={Object.entries(holds).filter(([name], i, all) =>
              all.findIndex(([t]) => t.toLowerCase() === name.toLowerCase()) === i)
              .map(([value, n]) => ({ value, label: `${value} · ${n} slots` }))} />
        </div>
      </div>
      {plans.length > 0 ? <>
        <p className="muted">Each slot holds {tons} t of one good. Enter round trips including loading
          (minutes or m:ss). Saved ship times take precedence. Estimates apply to untimed and additional ships on that run.</p>
        <div className="shipTotals">
          <b>{loads.filter(l => l.kind === "assigned").length} assigned</b>
          <b>{idle} idle {idle === 1 ? "ship" : "ships"} used</b>
          <b>{extra} extra {extra === 1 ? "ship" : "ships"}</b>
          {ready < plans.length && <span>{plans.length - ready} incomplete</span>}
        </div>
        {plans.map(p => (
          <section key={p.id} className="shipment">
            <header>
              <strong>{p.from} → {p.to}</strong>
              <label>Est. lap
                <Input aria-label={`Estimated lap from ${p.from} to ${p.to}`}
                  placeholder="m:ss" value={estimates[p.id] || ""}
                  onChange={e => change({ estimates: { ...estimates, [p.id]: e.target.value } })} />
              </label>
            </header>
            {p.goods.map(g => {
              const row = ledgers[p.to]?.find(r => r.name.toLowerCase() === g.good.toLowerCase());
              const consumption = row && Math.max(0, row.used - (row.dockOut || 0) - (row.exp || []).reduce((n, x) => n + x.tpm, 0));
              return (
                <div className="shipDemand" key={g.good}>
                  <span><GoodIcon name={g.good} game={game} /> {g.good}
                    {consumption != null && <em> · consumes {fmt(consumption)} t/min</em>}
                  </span>
                  <span>{g.proposed > 0 && <em>{g.proposed === g.rate ? "Proposed" : fmt(g.proposed) + " proposed"} · </em>}
                    Ship {fmt(g.rate)} t/min
                  </span>
                </div>
              );
            })}
            {p.unknown.length > 0 && <p>Record source production for {p.unknown.join(", ")} to size this run.</p>}
            {p.unsized.length > 0 && <p>Choose a known ship type for {p.unsized.join(", ")}.</p>}
            {((p.needsTime && !p.estimate) || p.needsEstimate) && <p className="muted">
              Enter a lap time to size {p.loads.length ? "the remaining cargo" : "this run"}.
            </p>}
            {p.loads.map((l, i) => (
              <div key={i} className="shipLoad">
                <strong>{l.kind === "extra" ? `Add ${l.count} × ${l.type}` :
                  `${l.kind === "idle" ? "Idle · " : ""}${l.name} · ${l.type}`}</strong>
                <span> · {fmt(l.minutes)} min · {l.used}/{l.holds} slots</span>
                {l.cargo.map(c => <div key={c.good}>{c.good} · {c.tons} t per lap{l.count > 1 ? " each" : ""} · {c.slots} slot{c.slots === 1 ? "" : "s"}</div>)}
              </div>
            ))}
          </section>
        ))}
        <p className="muted">Suggested loads repack each run. Larger flows get first pick of idle ships.
          Loads are per ship. {failed ? "Preview settings could not be saved." : "Preview settings stay on this browser for this save."}</p>
      </> : <p>No shipments to size yet. Record production and demand on Islands or assign a ship in Fleet.</p>}
      {missing.length > 0 && <details><summary>Without a matched supply · {missing.length}</summary>
        {missing.map(m => <div key={JSON.stringify([m.island, m.good])}>{m.island} · {m.good} · {fmt(m.rate)} t/min short</div>)}
      </details>}
    </section>
  );
}
