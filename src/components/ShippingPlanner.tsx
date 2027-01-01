import { Empty } from "./ui/empty";
import { PageHeader, Panel, Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { Label } from "./ui/label";
import { TraderPicker } from "./TraderStops";
import { activeHubs, centralHub, destination } from "@/lib/distribution";
import { projectedCargo } from "@/lib/surplus";
import { taskBuildSteps, SHIP_IN } from "@/lib/autotasks";
import { SupplyPickup } from "./SupplyPickup";
import { useState } from "react";
import { fmt } from "@/lib/data";
import { GAME_CONTENT, gameKey, type Game } from "@/lib/games";
import type { LedgerRow, TradeSuggestion } from "@/lib/ledger";
import type { RouteBoard } from "@/lib/routes";
import { Button } from "./ui/button";
import { routeInstructions, shippingPlan } from "@/lib/shipping";
import { priorityFreight } from "@/lib/shippingChecklist";
import { shipLabels, useCompanion } from "@/lib/store";
import { fleetBatch, fleetTasks, recordOrder, undoFleet } from "@/lib/fleetOrders";
import { Checkbox } from "./ui/checkbox";
import { unlockedShips } from "@/lib/unlockedShips";
import { ShippingOptimiser } from "./ShippingOptimiser";
import { CollectionReview } from "./CollectionReview";
import { GoodIcon } from "./GoodIcon";
import { Input } from "./ui/input";
import { Dropdown } from "./ui/Dropdown";

interface Preview {
  reserve?: string;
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
    return { hub: raw.hub, type: raw.type, estimates, reserve: typeof raw.reserve === "string" ? raw.reserve : "" };
  } catch {
    return empty;
  }
}

export function ShippingPlanner({ active, game, board, suggestions, ledgers, setup, onSetup, optimiser }: {
  active: boolean;
  setup?: boolean;
  optimiser?: boolean;
  onSetup?: () => void;
  game: Game;
  board: RouteBoard;
  suggestions: TradeSuggestion[];
  ledgers: Record<string, LedgerRow[]>;
}) {
  const { data, saveId } = useCompanion();
  const { shipHolds: holds, shipUpkeep, slotTons: tons } = GAME_CONTENT[game];
  const key = gameKey(game, "anno_cargo_preview_" + saveId);
  const [preview, setPreview] = useState(() => readPreview(key));
  const [selected, select] = useState("");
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
  if (!active || !holds || !tons) return null;
  const { hub, estimates } = preview;
  const type = Object.hasOwn(holds, preview.type) ? preview.type : "Cargo Ship";
  const newShips = optimiser ? unlockedShips(data) : undefined;
  const central = game === "anno1800" ? centralHub(data) : undefined;
  const via = !central && data.islands.includes(hub) ? hub : "";
  const freight = central ? projectedCargo(data,ledgers,suggestions) : suggestions;
  const { plans, missing, limited, priced } = shippingPlan({
    central, hubFor:central ? good=>destination(data,good) : undefined, setups: game === "anno1800" ? data.islandSetups : undefined,
    board, suggestions: optimiser ? priorityFreight(data,ledgers,freight) : freight, ledgers, fleet: data.ships, holds, tons, upkeep: shipUpkeep,
    hub: via, extraType: newShips?.[0] ?? type, newShips, estimates,
  });
  if (optimiser) return <ShippingOptimiser plans={plans} ledgers={ledgers}
    estimate={(id,value)=>change({estimates:{...estimates,[id]:value}})}/>;
  const needs = setup && game === "anno1800" ? taskBuildSteps(data,game) : {};
  const pickups = setup ? data.islands.flatMap(island => [
    ...Object.entries(needs[island] || {}).flatMap(([name,w])=>name.startsWith(SHIP_IN) && w.tpm ?
      [{island, good:w.good, rate:w.tpm, bought:false}] : []),
    ...(data.islandTrade?.[island] || []).map(good=>({island,good,bought:true,
      rate:Math.max(0,-(ledgers[island]?.find(r=>r.name===good)?.net || 0))})),
  ]) : [];
  const empty = board.legs.flatMap(leg => leg.goods.filter(g => g.tpm === 0).map(g =>
    `${leg.from} → ${leg.to} · ${g.good}`));
  const routeName = (p: typeof plans[number]) => p.via?.length ? [p.from,...p.via,p.to].join(" → ") : p.from + (p.returns.length ? " ⇄ " : " → ") + p.to;
  const current = plans.find(p => p.id === selected) ?? plans[0];
  const reserve = preview.reserve?.trim();
  const minutes = reserve && Number.isFinite(+reserve) && +reserve >= 0 ? +reserve : undefined;
  const loads = plans.flatMap(p => p.loads);
  const extra = loads.filter(l => l.kind === "extra").reduce((n, l) => n + l.count, 0);
  const transfers = loads.filter(l => l.kind === "transfer").length;
  const idle = loads.filter(l => l.kind === "idle").length;
  const totalUpkeep = plans.every(p => p.upkeepPerMinute != null)
    ? plans.reduce((sum, p) => sum + p.upkeepPerMinute!, 0) : undefined;
  const ready = plans.filter(p => p.loads.length && !p.needsEstimate).length;
  return (
    <Panel className="shipPlanner">
      <PageHeader title={setup ? "Route setup" : "Cargo planner"} description={<>{plans.length} {plans.length === 1 ? "run" : "runs"} · {ready} sized</>}/>
      {setup ? <p>Follow these orders in the game. Times include sailing, loading and unloading. Saved ship times take priority.</p> :
      <p>Preview existing shipments plus new matches between island surpluses and shortages.
        Changes here leave your routes and ships untouched.</p>}
      {game === "anno1800" && <CollectionReview ledgers={ledgers} />}
      <FleetChecklist plans={plans} />
      {!!pickups.length && <div className="flex flex-wrap items-center gap-2 mb-3">
        <strong>Imports</strong>
        {pickups.map(p=><SupplyPickup key={JSON.stringify([p.island,p.good])} {...p}
          label={p.good+" → "+p.island+(p.bought ? " · arranged" : "")} />)}
      </div>}
      {(!setup || !!plans.length) && <div className="shippingTools">
        {setup && plans.length > 1 && <div>Route
          <Dropdown ariaLabel="Route to set up" value={current.id} onChange={select}
            options={plans.map(p => ({ value:p.id, label:routeName(p) }))} />
        </div>}
        {central ? <div>Distribution hubs · <b>{activeHubs(data).join(", ")}</b></div> : <div>New shipments
          <Dropdown value={via} onChange={hub => change({ hub })} ariaLabel="Distribution hub"
            options={[{ value: "", label: "Direct routes" }, ...data.islands.map(value =>
              ({ value, label: `Via ${value}` }))]} />
        </div>}
        <div>Extra ship type
          <Dropdown value={type} onChange={type => change({ type })} ariaLabel="Extra ship type"
            options={Object.entries(holds).filter(([name], i, all) =>
              all.findIndex(([t]) => t.toLowerCase() === name.toLowerCase()) === i)
              .map(([value, n]) => ({ value, label: `${value} · ${n} slots` }))} />
        </div>
      </div>}
      {via && game === "anno1800" && <p>This preview routes all new matches through {via} where possible.
        Use Distribution circuits to compare one good at a time.</p>}
      {central && <p>These suggestions assume other islands send spare goods to the assigned hub first. Check stock before loading. Only recorded shipments count towards supply.</p>}
      {plans.length > 0 ? <>
        {setup ? <Label className="routeReserve">Keep back
          <Input type="number" aria-label="Reserve minutes" min={0} step="any" placeholder="Auto"
            value={preview.reserve ?? ""} onChange={e => change({ reserve: e.target.valueAsNumber < 0 ? "0" : e.target.value })} />
          minutes of local use across all routes
          <span className="muted">{minutes === undefined ? "Auto uses the longest planned round trip for each good." : "Clear for automatic reserves."}</span>
        </Label> : <>
        <p className="muted">Each slot holds {tons} t of one good. Enter round trips including loading
          (minutes or m:ss). Saved ship times take precedence. Estimates apply to untimed and additional ships on that run.</p>
        <div className="shipTotals">
          <b>{loads.filter(l => l.kind === "assigned").length} assigned</b>
          <b>{idle} idle {idle === 1 ? "ship" : "ships"} used</b>
          {!!transfers && <b>{transfers} reassigned</b>}
          <b>{extra} extra {extra === 1 ? "ship" : "ships"}</b>
          {totalUpkeep != null && <b>Planned routes · {fmt(totalUpkeep)} gold/min</b>}
          {ready < plans.length && <span>{plans.length - ready} incomplete</span>}
        </div>
        <p className="muted">The fleet plan minimizes extra ships first, then {priced ? "route upkeep" : "ship count because some upkeep prices are missing"}.
          Idle ships compete across timed runs. If extra ships are needed, the planner checks whether ships freed from direct runs can cover them using the new route’s estimate.
          {limited && " Large search limited. A better allocation may exist."}</p>
        </>}
        {(setup ? [current] : plans).map(p => (
          <section key={p.id} className="shipment">
            <header>
              <strong>{routeName(p)}</strong>
              {!setup && onSetup && <Button variant="outline" onClick={() => { select(p.id); onSetup(); }}>Set up route</Button>}
              <Label>{setup ? "Round trip (m:ss)" : "Est. lap"}
                <Input aria-label={`Estimated lap from ${p.from} to ${p.to}`}
                  placeholder="m:ss" value={p.estimateText}
                  onChange={e => change({ estimates: { ...estimates, [p.id]: e.target.value, [p.reverseId]: e.target.value } })} />
              </Label>
            </header>
            {p.upkeepPerMinute !== undefined && <p>
              Route upkeep <b>{fmt(p.upkeepPerMinute)} gold/min</b> · {fmt(p.volume, 2)} t/min both ways combined
            </p>}
            {!!p.released.length && <p className="muted">Not needed on this run · {p.released.join(", ")}</p>}
            {setup && (p.trader || (central && p.goods.some(g=>destination(data,g.good)===p.from) && data.islands.includes(p.to))) &&
              <div className="flex flex-wrap items-center gap-2">Final trader
                <TraderPicker from={p.from} to={p.to} via={p.via}/>
              </div>}
            {p.trader && <p>After {p.to} · sell outbound leftovers at {p.trader.name} ({GAME_CONTENT.anno1800.regionLabels[p.trader.region]}).
              Keep return cargo in separate slots. Include this stop in measured and estimated laps.
              {!!p.protectedGoods.length && <b> Never sell hub supplies · {p.protectedGoods.join(", ")}</b>}</p>}
            {[p.goods, p.returns].map((goods, index) => {
              const target = index ? p.from : p.to;
              if (!goods.length) return null;
              return <div key={index} className="mt-2">
                <b>{index ? "Return" : "Outbound"} · {index ? p.to : p.from} → {!index && p.via?.length ? [...p.via,target].join(" → ") : target}</b>
                {goods.map(g => {
                  const row = ledgers[target]?.find(r => r.name.toLowerCase() === g.good.toLowerCase());
                  const consumption = row && Math.max(0, row.used - (row.dockOut || 0) - (row.exp || []).reduce((n, x) => n + x.tpm, 0));
                  return <div className="shipDemand" key={g.good}>
                  <span><GoodIcon name={g.good} game={game} /> {g.good}
                    {!setup && !p.via?.length && consumption != null && <em> · consumes {fmt(consumption,3)} t/min</em>}
                  </span>
                  <span>{g.proposed > 0 && <em>{g.proposed === g.rate ? "Proposed" : fmt(g.proposed,3) + " proposed"} · </em>}
                    {fmt(g.rate,3)} t/min</span>
                </div>;})}
              </div>;
            })}
            {!p.returns.length && <p className="muted">No return cargo matched.</p>}
            {p.unknown.length > 0 && <p>Record source production for {p.unknown.join(", ")} to size this run.</p>}
            {p.unsized.length > 0 && <p>Choose a known ship type for {p.unsized.join(", ")}.</p>}
            {((p.needsTime && !p.estimate) || p.needsEstimate) && <p className="muted">
              Enter a lap time to size {p.loads.length ? "the remaining cargo" : "this run"}.
            </p>}
            {setup && p.via?.length ? <div>
              <b>Shared load · drop off in order</b>
              {[...p.via,p.to].map(stop=><div key={stop}>{stop} · {p.goods.map(g=>{
                const tpm=board.legs.find(l=>l.from===p.from && l.to===stop)?.goods.find(c=>c.good===g.good)?.tpm;
                return tpm==null ? null : g.good+" "+fmt(tpm,3)+" t/min";
              }).filter(Boolean).join(", ")}</div>)}
              See Route checks for tonnes per stop on the longest trip.
            </div> : setup && p.loads.length > 0 && !p.needsEstimate &&
              <PortOrders game={game} from={p.from} to={p.to} orders={routeInstructions(p,plans,ledgers,tons,minutes,data.islandSetups)} />}
            {!setup && p.loads.map((l, i) => (
              <div key={i} className="shipLoad">
                <strong>{l.kind === "extra" ? `Add ${l.count} × ${l.type}` :
                  `${l.kind === "idle" ? "Idle · " : ""}${l.name} · ${l.type}`}</strong>
                {l.fromRun && <b> · Move from {l.fromRun}</b>}
                <span> · {fmt(l.minutes)} min per round trip · {fmt(100 * (l.used + l.returnUsed) / ((p.trader ? 1 : 2) * l.holds),0)}% of {p.trader ? "dedicated" : "round-trip"} slots used</span>
                <div className="portPair">{[l.cargo,l.returnCargo].map((cargo,i) => <div key={i}>
                  <b>{i ? "Return" : "Outbound"} · {i ? l.returnUsed : l.used}/{l.holds} slots</b>
                  {!cargo.length && <div>Empty</div>}
                  {cargo.map(c => <div key={c.good}>{c.good} · {c.tons} t per lap{l.count > 1 ? " each" : ""} · {c.slots} slot{c.slots === 1 ? "" : "s"}</div>)}
                </div>)}</div>
              </div>
            ))}
          </section>
        ))}
        <p className="muted">{setup ? "Final trader choices are saved with this playthrough. Tick fleet tasks after making the changes in game." :
          "Loads are per ship. The preview leaves assignments unchanged. Ships sitting out still cost upkeep."} {failed ? "Preview settings could not be saved." : "Preview settings stay on this browser for this save."}</p>
      </> : pickups.length ? null : <Empty>No shipments to size yet. On Islands, record a surplus on one island and demand for the same good on another. You can also assign a ship in Fleet.</Empty>}
      {setup && empty.length > 0 && <Disclosure><DisclosureTitle>No cargo available ({empty.length})</DisclosureTitle>
        {empty.map(text => <div key={text}>{text} · check production and export limits</div>)}
      </Disclosure>}
      {missing.length > 0 && <Disclosure open={setup || undefined}><DisclosureTitle>Without a matched supply · {missing.length}</DisclosureTitle>
        {missing.map(m => <div key={JSON.stringify([m.island, m.good])}>{m.island} · {m.good} · {fmt(m.rate)} t/min short</div>)}
      </Disclosure>}
    </Panel>
  );
}

function FleetChecklist({ plans }: { plans: ReturnType<typeof shippingPlan>["plans"] }) {
  const { data, queueFleet, closeFleet, toggleQuest, setFleetPurchase } = useCompanion();
  const tasks = fleetBatch(data.quests);
  const batch = tasks[0]?.fleet?.batch;
  if (!batch) {
    const ready = plans.filter(p => p.loads.length && !p.needsEstimate);
    if (!ready.length) return null;
    const imported = ready.some(p => p.ships.some(s => {
      const ship = data.ships[s.idx];
      return ship?.a7sRoute || ship?.observed;
    }));
    // Keep batched extra loads compact while the player types lap times.
    const count = ready.reduce((sum, p) => sum + p.loads.reduce((n, l) => n + l.count, 0), 0);
    const apply = () => queueFleet(fleetTasks(ready, data.ships, shipLabels(data.ships)));
    const actionable = !imported || ready.some(p => p.loads.some(l => l.kind !== "assigned") ||
      p.ships.some(s => !data.ships[s.idx]?.a7sRoute && !data.ships[s.idx]?.observed));
    return <div className="fleetChecklist my-3">
      {actionable && count > 0 && <>
        <Button variant="outline" onClick={apply}>Apply as tasks</Button>
        <p>Only sized runs are included. Build or buy any extra ships, then tick each task after assigning the route in game.
          New ships use the selected extra ship type.</p>
      </>}
      {imported && <p>Imported ships keep their recorded routes. Review those in game separately.</p>}
    </div>;
  }
  const done = tasks.filter(q => q.done).length;
  const canUndo = !done || !!undoFleet(data, batch);
  return <section className="fleetChecklist my-3">
    <div className="flex flex-wrap items-center gap-2">
      <strong>In-game fleet tasks · {done}/{tasks.length}</strong>
      <Button variant="outline" disabled={!canUndo} onClick={() => closeFleet(batch, true)}>Undo fleet plan</Button>
      {(!canUndo || done === tasks.length) &&
        <Button variant="outline" onClick={() => closeFleet(batch, false)}>
          {done === tasks.length ? "Finish plan" : "Keep changes and cancel pending tasks"}
        </Button>}
    </div>
    <p>Tick here or in Tasks after each change in game. Undo removes these tasks and restores the recorded ships in the planner only.</p>
    {tasks.some(q => !q.fleet?.before || q.fleet?.purchaseTitle) && <p>
      Bought a ship? Log it as idle now and tick the assignment when it sails. Undo fleet plan keeps purchased ships.
    </p>}
    {!canUndo && <p role="alert">A completed ship has changed since you ticked it. Undo is disabled to protect your edits.</p>}
    {tasks.map(q => {
      const conflict = !recordOrder(data, q.fleet!, !q.done);
      return <div key={q.id} className="my-2">
        <div className="flex items-center gap-2">
          <Checkbox checked={q.done} disabled={conflict} aria-label={q.t}
            onCheckedChange={value => toggleQuest(data.quests.indexOf(q), value === true)} />
          <strong>{q.t}</strong>
          {!q.done && q.id && (!q.fleet!.before || q.fleet!.purchaseTitle) &&
            <Button variant="outline" disabled={conflict}
              aria-label={(q.fleet!.purchaseTitle ? "Undo purchase of " : "Log as bought · ") + q.fleet!.after.name}
              onClick={() => setFleetPurchase(q.id!, !q.fleet!.purchaseTitle)}>
              {q.fleet!.purchaseTitle ? "Undo purchase" : "Log as bought"}
            </Button>}
        </div>
        <div className="muted">{q.note}</div>
        {conflict && <div role="alert">Ship or island changed. Review the fleet and replan.</div>}
      </div>;
    })}
  </section>;
}

function duration(minutes: number) {
  const seconds = Math.max(1, Math.round(minutes * 60));
  const m = Math.floor(seconds / 60), s = seconds % 60;
  return [m && m + " min", s && s + " sec"].filter(Boolean).join(" ");
}

function PortOrders({ game, from, to, orders }: {
  game: Game; from: string; to: string; orders: ReturnType<typeof routeInstructions>;
}) {
  const { goods, loads, ships, spacing } = orders;
  return <div className="portOrders">
    <p><strong>{ships} ship{ships === 1 ? "" : "s"}</strong>
      {spacing ? ` · Stagger departures by about ${duration(spacing)}. Repeat each ship’s run every ${duration(loads[0].minutes)}.`
        : ships === 1 ? ` · Send every ${duration(loads[0].minutes)}. Repeat continuously.`
        : " · Repeat each ship’s run continuously at its own pace."}
    </p>
    <strong>Set minimum stock at each trading post</strong>
    <div className="portPair">
      {(["source", "destination"] as const).map(end => <div key={end}>
        <b>{end === "source" ? from : to}</b>
        {goods.map(g => <div className="portLine" key={g.good}>
          <span>{g.good} <small className="muted"> · {fmt(g[end].local,3)} t/min local</small></span>
          <strong>Keep {g[end].keep} t</strong>
        </div>)}
      </div>)}
    </div>
    {loads.length > 1 && <p>Use separate routes for different load lists. Each ship repeats its own list.</p>}
    {loads.map((l, i) => <section key={i} className="portManifest">
      <strong>{l.kind === "extra" ? `Add ${l.count} × ${l.type}` : `${l.name} · ${l.type}${l.kind === "idle" ? " (idle)" : ""}`}</strong>
      {l.fromRun && <b> · Move from {l.fromRun}</b>}
      <span>{l.count > 1 ? " · per ship" : ""}{!spacing && ships > 1 ? " · every " + duration(l.minutes) : ""}</span>
      <div className="portPair">
        {[from,to].map((port,i) => {
          const unload = i ? l.slots : l.returnSlots;
          const load = i ? l.returnSlots : l.slots;
          return <div key={port}>
            <b>{i+1} · {port}</b>
            {[unload,load].map((slots,action) => slots.map(c => <div className="portLine" key={action+"-"+c.slot}>
              <span><small className="muted">Slot {c.slot}</small> <GoodIcon name={c.good} game={game} /> {c.good}</span>
              <strong>{action ? "Load" : "Unload"} {c.tons} t</strong>
            </div>))}
            <small>{load.length ? `Before pickup at ${port} · ` : i && l.saleSlots.length ? "Carry leftovers to the trader" : "Depart empty"}
              {(i ? l.returnCargo : l.cargo).map(c => {
                const keep = goods.find(g => g.good === c.good)![i ? "destination" : "source"].keep;
                return `${c.good} ${keep + c.tons} t in stock`;
              }).join(" · ")}</small>
          </div>;
        })}
      </div>
      {orders.trader && (l.saleSlots.length ? <div className="mt-2">
        <b>3 · {orders.trader.name} · {GAME_CONTENT.anno1800.regionLabels[orders.trader.region]}</b>
        <div>Leave “Wait to unload” and “Discard cargo” off at {to}.</div>
        {l.saleSlots.map(c=><div key={c.slot}>Slot {c.slot} · Sell remaining {c.good} (up to {c.tons} t)</div>)}
        {l.returnSlots.map(c=><div key={c.slot}>Slot {c.slot} · Keep {c.good} aboard for {from}</div>)}
      </div> : <p>Skip the trader on this load. Keep all cargo for {from}.</p>)}
    </section>)}
    <small className="muted">{orders.trader ? "Only unload the listed sale slots at the trader. Leave pickup slots untouched." : loads.some(l=>l.returnUsed) ? "Unload before reusing a slot. Leave space at both ports or leftover goods can block the return load." :
      `Allow room at ${to}. Return empty to ${from}.`} Loads round up to whole tonnes.</small>
  </div>;
}
