"use client";
import { useActionDialog } from "./ui/ActionDialog";
import { Empty } from "./ui/empty";
import { Card } from "./ui/card";
import React, { useEffect, useRef, useState } from "react";
import { fmt } from "@/lib/data";
import { deliveryCheck } from "@/lib/twoWay";
import { DATASETS } from "@/lib/dataset";
import { airshipType, mailFlight } from "@/lib/airServices";
import { GAMES, GAME_CONTENT, type Game } from "@/lib/games";
import { ITEM_RARITY_ORDER, RARITY_COLOR, itemIn, itemTitle, eligibleSocket, shipSocket } from "@/lib/items";
import type { RouteVisit } from "@/lib/supplyAlerts";
import type { RouteBoard, RouteShipRef } from "@/lib/routes";
import { lapMinutes } from "@/lib/shipping";
import { nextShipLabel, useCompanion, type ShipItem } from "@/lib/store";
import type { Ledgers } from "./trackerShared";
import { Fa, faPlus, faShip } from "@/lib/fa";
import { GoodIcon } from "./GoodIcon";
import { Chip } from "./ui/Chip";
import { Dropdown } from "./ui/Dropdown";
import { routeCards, availableCarrier } from "@/lib/routes";
import { Suggest } from "./ui/Suggest";
import { PageTitle } from "./ui/PageLayout";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

// Legendary down to Common; Quest items (a kind, not a level) last.
const shipRank = (r: string) => (r === "Quest" ? -1 : ITEM_RARITY_ORDER[r] ?? -2);

/** Every good's display name per game, A–Z — the cargo box's suggestions, and
 *  the tracker's. */
export const GOOD_NAMES_BY_GAME = Object.fromEntries(
  GAMES.map((g) => [
    g.id,
    [...new Set(Object.values(DATASETS[g.id].goods).map((x) => x.name))].sort(),
  ])
) as Record<Game, string[]>;

// What a ship is on (build 76). Deliberately short and tap-only — the fleet
// list answers "where did I leave it and is it busy", not "what is in the hold".
// Game-agnostic: a trade route is a trade route in Rome too.
export const TRADE_JOB = "Trade route";
// The one entry that isn't a job but an ending (build 85). A sunk ship stays on
// the list rather than being removed: it's a record of what the pirates took,
// and picking anything else brings it back if you were only marking it lost.
export const DESTROYED = "Destroyed";
// …and the other way a ship leaves: sold, scrapped, paid off (build 88). It
// reads the same on the list — out of the fleet, still on the record — but it
// isn't a loss, so it doesn't wear the skull.
export const DECOMMISSIONED = "Decommissioned";
const SHIP_JOBS = [
  TRADE_JOB,
  "Expedition",
  "Exploring",
  "Escort",
  // Build 91: the standing job an escort isn't — a warship left circling your
  // own waters rather than tied to a convoy.
  "Patrol",
  "Idle",
  "In for repairs",
  DESTROYED,
  DECOMMISSIONED,
];
const isLost = (s: ShipItem) => (s.doing || "") === DESTROYED;
const isRetired = (s: ShipItem) => (s.doing || "") === DECOMMISSIONED;
/** Off the fleet, however it went: nothing to count, nowhere to be. */
const isGone = (s: ShipItem) => isLost(s) || isRetired(s);
const CLEAR = "__none";

/** Job menu, keeping whatever is already stored even if it isn't one of ours —
 *  a ship that carried free text from build 75 shouldn't lose it silently. */
/** The one number in the app nothing can tell you (build 135): how long a ship
 *  takes to go there, unload and come back. It depends on where the two islands
 *  sit on YOUR map and on how fast this hull is, so no wiki, pack or extractor
 *  has it — you watch a lap once and type it in. "More or less" is the whole
 *  point: it only has to be close enough to tell one hull from three.
 *
 *  Shaped like M13's ⏱ teach chip, because it is the same bargain in the same
 *  place: a number only the player can see, typed once, after which the app
 *  can do arithmetic it otherwise can't. Accepts "4", "4.5" or "4:30". */
function LapChip({
  ship, rates,
  onSave,
}: {
  ship: RouteShipRef; rates:boolean;
  onSave: (rt: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState("");
  // "4:30" is how the game shows you a time, so take it as well as "4.5".
  const val = lapMinutes(v) ?? null;
  const save = () => {
    if (val === null) return;
    onSave(val);
    setOpen(false);
  };
  if (!open)
    return (
      <Chip
        on={ship.moves !== undefined} className="schip laptime"
        title={
          ship.moves !== undefined
            ? `${ship.name} has a ${fmt(ship.rt!)} min lap and a full-hold capacity of ${fmt(
                ship.moves
              )} t/min. Press to change it.`
            : ship.holds === undefined
              ? `Record a round trip for ${ship.name}. Cargo capacity is unknown for this ship type.`
              : `How long ${ship.name} takes to get there, unload and come back. Watch one lap — near enough will do.`
        }
        onClick={() => {
          setV(ship.rt ? fmt(ship.rt, 3) : "");
          setOpen(true);
        }}
      >
        {ship.rt ? `⏱ ${ship.measured ? "≈ " : ""}${fmt(ship.rt)} min${ship.via?.length ? " round trip" : ""}${rates && ship.moves !== undefined ? " · max " + fmt(ship.moves) + " t/min" : ""}` : "+ Time"}
      </Chip>
    );
  return (
    <Chip as="span" lit className="schip teachform laptime">
      Round trip
      <Input
        placeholder="min"
        title="Minutes there and back, including loading — 4, 4.5 or 4:30"
        value={v}
        autoFocus
        inputMode="decimal"
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") setOpen(false);
        }}
        style={{ width: "4em" }}
      />
      min
      <Button disabled={val === null} title="Save this lap time" onClick={save}>
        ✓
      </Button>
      {ship.rt !== undefined && !ship.measured && (
        <Button
          title="Forget it — the route has changed"
          onClick={() => {
            onSave(0);
            setOpen(false);
          }}
        >
          🗑
        </Button>
      )}
      <Button title="Never mind" onClick={() => setOpen(false)}>
        ✕
      </Button>
    </Chip>
  );
}

// A new hull takes only unassigned cargo. Keep the remaining goods
// available for another ship when the chosen type has fewer slots.
function AssignCarrier({ leg, game, onFleet }: {
  leg: RouteBoard["legs"][number]; game: Game; onFleet: () => void
}) {
  const { data, setShip, addShip } = useCompanion();
  const [name, setName] = useState("");
  const cargo = leg.goods.filter(g => !g.ships.length).map(g => g.good);
  if (!cargo.length) return null;
  const free = data.ships.filter(availableCarrier);
  const selected = free.find(s => s.name === name);
  const {shipTypes,shipHolds} = GAME_CONTENT[game];
  const route = (type?:string) => {
    const slots = Object.entries(shipHolds ?? {}).find(([key])=>key.toLowerCase()===type?.toLowerCase())?.[1];
    return { doing:TRADE_JOB, from:leg.from, to:leg.to, cargo:cargo.slice(0,slots ?? cargo.length) };
  };
  return (
    <div className="carrierTools">
      {!!free.length && <>
        <Dropdown ariaLabel={`Carrier from ${leg.from} to ${leg.to}`} placeholder="Choose ship"
          value={selected?.name || ""} onChange={setName}
          options={free.map(s => ({ value: s.name, label: [s.name, s.type].filter(Boolean).join(" · ") }))} />
        <Button variant="outline" disabled={!selected} onClick={() => {
          if (selected) setShip(data.ships.indexOf(selected), route(selected.type));
        }}>Assign ship</Button>
      </>}
      {shipTypes.length ? <Dropdown ariaLabel={`Add ship by type from ${leg.from} to ${leg.to}`}
        placeholder="+ Add ship" value="" hints
        options={shipTypes.map(type=>{
          const load = route(type).cargo;
          return {value:type,label:type,title:load.length<cargo.length ? load.join(", ") : undefined};
        })}
        onChange={type=>{if (type) addShip("",type,route(type));}} />
        : <Button variant="outline" onClick={onFleet}>+ Add ship</Button>}
    </div>
  );
}

// The board estimates allocation from island ledgers. A lap time is a
// separate capacity check, never evidence that a delivery actually arrived.
function RouteManifest({leg,game,ledgers,onShip,onTime,rates,multiStop}:{
  multiStop: Map<string,RouteShipRef & {limit?:number}>;
  leg:RouteBoard["legs"][number]; game:Game; ledgers:Ledgers; rates:boolean;
  onShip:(idx:number)=>void; onTime:(idx:number,rt:number)=>void;
}) {
  const norm=(s:string)=>s.trim().toLowerCase();
  const rows=(name:string)=>ledgers[name] ?? ledgers[Object.keys(ledgers).find(n=>norm(n)===norm(name)) ?? ""] ?? [];
  const source=rows(leg.from), destination=rows(leg.to);
  const cargo=leg.goods.map(g=>{
    const row=destination.find(r=>norm(r.name)===norm(g.good));
    const origin=source.find(r=>norm(r.name)===norm(g.good));
    const onward=(row?.exp ?? []).some(e=>e.tpm>1e-9);
    const short=row && !row.traded && row.net < -1e-9;
    const idle=g.tpm!==undefined && g.tpm<=1e-9;
    const state = !g.ships.length ? ["warn","No ship"] :
      leg.directSale ? ["covered","Sell surplus"] :
      g.tpm===undefined ? ["unknown","No estimate"] :
      idle ? ["warn",origin && origin.net<=1e-9 ? "No surplus" : "No transfer"] :
      short ? ["warn","Still short"] :
      onward ? ["relay","Onward supply"] :
      !row || row.net>=g.tpm-1e-9 ? ["stock","For storage"] :
      ["covered","Demand covered"];
    return {g,state};
  });
  const carriers = new Map<string,RouteShipRef | undefined>(leg.ships.map(sh=>[sh.name,sh]));
  for (const {g} of cargo) for (const name of g.ships.length ? g.ships : [""])
    if (!carriers.has(name)) carriers.set(name,multiStop.get(name));
  return <div className="routeManifest">
    {[...carriers].map(([name,sh])=>{
      const goods=cargo.filter(({g})=>name ? g.ships.includes(name) : !g.ships.length);
      const limit=multiStop.get(name)?.limit;
      return <div key={sh ? "ship"+sh.idx : "other"+name} className="carrierPair" role="group"
        aria-label={name || "Unassigned goods"}>
        {sh ? <Button variant="ghost" className="routeship" title={"Open "+name+" in Fleet"} onClick={()=>onShip(sh.idx)}>
          <Fa icon={faShip}/><span><strong>{name}</strong>{sh.type && <em>{sh.type}</em>}</span>
        </Button> : <strong>{name || "Unassigned"}</strong>}
        <div className="routegoods">
          {!goods.length && <span className="muted">No cargo selected</span>}
          {goods.map(({g,state:[tone,label]})=>
            <span key={g.good} className="cargochip" data-tone={tone}
              title={g.good+" · "+label+" at "+(label==="No surplus" ? leg.from : leg.to)+(leg.directSale ? " · "+leg.directSale : "")+(g.ships.length>1 ? " · Shared by "+g.ships.join(", ") : "")}>
              <GoodIcon name={g.good} game={game} size={24}/>
              <span><b>{g.good}</b><small>{sh?.returnGoods?.length && <>To {leg.to} · </>}{tone==="warn" && "⚠ "}{label}</small>
                {rates && g.tpm!==undefined && <em>{g.tpm>1e-9 && g.tpm<0.01 ? "<0.01" : fmt(g.tpm)} t/min{g.ships.length>1 && " total"}</em>}
              </span>
            </span>)}
          {sh?.returnGoods?.map(g=>{
            const row=source.find(r=>norm(r.name)===norm(g));
            const short=row && !row.traded && row.net < -1e-9;
            const rate=row?.imp?.find(i=>norm(i.from)===norm(leg.to))?.tpm;
            return <span key={"return-"+g} className="cargochip" data-tone={short?"warn":"covered"}>
              <GoodIcon name={g} game={game} size={24}/>
              <span><b>{g}</b><small>To {leg.from} · {short?"Still short":row?"Demand covered":"Return cargo"}</small>
                {rates && rate!=null && <em>{fmt(rate)} t/min</em>}
              </span>
            </span>;
          })}
        </div>
        {sh && !!GAME_CONTENT[game].slotTons && <div className="routeTiming">
          <LapChip ship={sh} rates={rates} onSave={(rt)=>onTime(sh.idx,rt)} />
          {limit!=null && Number.isFinite(limit) && <small title="Longest full loop including all stops. Combined routes use delivery demand only.">
            {sh.rt && sh.rt>limit ? "Over target · " : ""}Max lap {Math.floor(limit*10)/10} min
          </small>}
          {sh.load && <small hidden={!rates}>Planned load {fmt(sh.load.tons)} t/lap · {fmt(sh.load.percent)}% by weight · {sh.load.slots}/{sh.holds} slots</small>}
        </div>}
      </div>;
    })}
  </div>;
}

export function RouteBoardCard({
  detail, openRoute, onAll, board, game, ledgers, onShip, onTime, reviewIsland, onFleet, visit, onVisited,
}: {
  detail?: RouteBoard["legs"][number];
  openRoute?: (route:RouteVisit)=>void;
  onAll?: ()=>void;
  visit?: RouteVisit;
  onVisited?: () => void;
  board: RouteBoard;
  ledgers: Ledgers;
  game: Game;
  onShip: (idx: number) => void;
  onTime: (idx: number, rt: number) => void;
  reviewIsland?: (name: string) => void;
  onFleet: () => void;
}) {
  const { data } = useCompanion();
  const [query, setQuery] = useState("");
  const [rates, setRates] = useState(false);
  const [setup, setSetup] = useState(false);
  const cards=routeCards(board);
  const groups = {
    All: cards,
    Flagged: cards.filter(l => l.notes.some(n => !n.idea)),
    Ideas: cards.filter(l => l.notes.some(n => n.idea)),
    "Running fine": cards.filter(l => !l.notes.length),
  };
  // Return cargo and intermediate stops reference the same hull by name. Resolve it only
  // for display so capacity is still counted once, on the main leg.
  const multiStop = new Map<string,RouteShipRef & {limit?:number}>();
  for (const leg of board.legs) for (const ship of leg.ships)
    multiStop.set(ship.name,{...ship});
  // Both directions share a clock. The fastest filling slot sets the limit.
  const tons=GAME_CONTENT[game].slotTons;
  if (tons) for (const leg of board.legs) for (const g of leg.goods) {
    if (g.ships.length!==1 || !g.tpm || g.tpm<=0) continue;
    const ship=multiStop.get(g.ships[0]);
    if (!ship?.holds || ship.via?.length || ship.goods.length>ship.holds) continue;
    const recorded=data.ships[ship.idx];
    if (recorded?.collection?.returnTrader && recorded.returnCargo?.length===1) {
      if (leg.from!==recorded.to || leg.to!==recorded.from || g.good!==recorded.returnCargo[0]) continue;
      ship.limit=deliveryCheck(ledgers[leg.from]?.find(r=>r.name===g.good),ledgers[leg.to]?.find(r=>r.name===g.good),
        leg.from,leg.to,g.good,data.islandSetups,tons*ship.holds)?.max;
    } else ship.limit=Math.min(ship.limit ?? Infinity,tons/g.tpm);
  }
  const term = query.trim().toLowerCase();
  const [filter, setFilter] = useState<keyof typeof groups>("All");
  const shown = detail ? [detail] : groups[filter].filter(l =>
    [l.from, l.to, ...l.goods.flatMap(g => [g.good,...g.ships]), ...l.ships.flatMap(s => [s.name, s.type,...s.returnGoods ?? []])]
      .some(v => v?.toLowerCase().includes(term)));
  const destination = useRef<HTMLDivElement>(null);
  const target = visit && (cards.find(l => l.from === visit.from && l.to === visit.to) ??
    cards.find(l=>l.to===visit.from && l.from===visit.to && l.ships.some(s=>s.returnGoods?.length)));
  useEffect(() => {
    if (!visit) return;
    if (target && !destination.current) {
      // Clear filters only when they hide the requested run.
      setQuery("");
      setFilter("All");
      return;
    }
    destination.current?.focus({preventScroll:true});
    destination.current?.scrollIntoView({block:"center"});
    onVisited?.();
  }, [visit,target,onVisited,query,filter]);
  const endpoint = (name: string) => {
    const island = data.islands.find(i => i.toLowerCase() === name.toLowerCase());
    return island && reviewIsland
      ? <Button className="underline underline-offset-4" title={`View ${island}`} onClick={() => reviewIsland(island)}>{name}</Button>
      : <b>{name}</b>;
  };
  const tally = [
    cards.length ? `${cards.length} run${cards.length === 1 ? "" : "s"}` : "",
    board.issues ? `${board.issues} issue${board.issues === 1 ? "" : "s"}` : "",
    board.ideas ? `${board.ideas} idea${board.ideas === 1 ? "" : "s"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Card className="card routeBoard">
      <div className="hd">
        {detail ? <><Button variant="ghost" onClick={onAll}>← All trade routes</Button><PageTitle>{detail.from} → {detail.to}</PageTitle></> : <>
        <PageTitle>Trade routes</PageTitle>
        <span className="muted text-[12px]!">{tally || "No routes yet"}</span></>}
        <Button variant="outline" aria-pressed={rates} onClick={()=>setRates(!rates)}>{rates ? "Hide rates" : "Show rates"}</Button>
        {!detail && <Button variant="primary" aria-expanded={setup} onClick={() => setSetup(!setup)}>
          {setup ? "Close" : cards.some(l=>l.goods.some(g=>!g.ships.length)) ? "Assign a ship" : "Manage ships"}
        </Button>}
      </div>
      <div className="bd doc">
        {!!board.legs.length && <small className="muted">Supply estimates from island production and demand</small>}
        {!detail && setup && <div className="routeSetup">
          <p>Pick a ship to edit its job, ports and cargo. Each ship can run one route.</p>
          <div className="carrierTools">
            {data.ships.some(s => !isGone(s)) && <Dropdown ariaLabel="Ship to edit" placeholder="Choose ship"
              value="" options={data.ships.flatMap((s, i) => isGone(s) ? [] : [{
                value: String(i), label: [s.name, s.doing].filter(Boolean).join(" · "),
              }])} onChange={v => { setSetup(false); onShip(Number(v)); }} />}
            <Button variant="outline" onClick={onFleet}>Add a ship in Fleet</Button>
          </div>
        </div>}
        {!detail && board.loose.map((n, i) => (
          <p className="routenote routeloosenote" key={i}>⚠ {n.text}</p>
        ))}
        {!board.legs.length ? (
          <p>Choose Trade route as a ship’s job, then add both ports and cargo.
            Goods linked from island ledgers appear here too.</p>
        ) : (
          <>
            {!detail && <div className="routeTools">
              <div className="chips">
                {(Object.keys(groups) as (keyof typeof groups)[]).map(key => (
                  <Chip key={key} on={filter === key} onClick={() => setFilter(key)}>{key} {groups[key].length}</Chip>
                ))}
              </div>
              <Input type="search" placeholder="Island, ship or cargo" aria-label="Search routes"
                value={query} onChange={e => setQuery(e.target.value)} />
            </div>}
            {!shown.length && <p>No matching routes. <Button variant="outline" onClick={() => {
              setFilter("All");
              setQuery("");
            }}>Show all</Button></p>}
            {shown.map((l) => (
              <div
                ref={l === target ? destination : undefined}
                tabIndex={-1}
                aria-label={l.from+" → "+l.to}
                className={
                  "routeleg" +
                  (l.notes.some((n) => !n.idea) ? " routebad" : l.notes.length ? " routeidea" : "")
                }
                key={`${l.from}\u0000${l.to}`}
              >
                <div className="routeTitle">
                <p className="routehd">
                  {endpoint(l.from)} <span className="routearrow">{l.ships.some(s=>s.returnGoods?.length)?"⇄":"→"}</span> {endpoint(l.to)}
                </p>
                {openRoute && !detail && <Button variant="outline" aria-label={`View route from ${l.from} to ${l.to}`}
                  onClick={()=>openRoute({from:l.from,to:l.to})}>View route</Button>}
                {!!l.notes.length && <span className="routeState">{l.notes.some(n => !n.idea) ? "Needs attention" : "Suggestion"}</span>}
                </div>
                <RouteManifest leg={l} multiStop={multiStop} game={game} ledgers={ledgers} rates={rates} onShip={onShip} onTime={onTime}/>
                {/* What it has to shift against what it can (build 135). Only
                    once every hull is timed — a part-timed figure is a floor,
                    and showing it as the answer would read as a shortfall that
                    isn't there. */}
                {l.needed > 0 && l.ships.length > 0 && !l.untimed.length && l.capacity > 0 && (
                  <p className="routecap" hidden={!rates}>
                    Cargo <b>{fmt(l.needed)}</b> t/min · Max capacity <b>{fmt(l.capacity)}</b> t/min before slot rounding
                  </p>
                )}
                <AssignCarrier leg={l} game={game} onFleet={onFleet} />
                {l.notes.filter(n=>n.kind!=="empty" && n.kind!=="no-ship").map((n, i) => (
                  <p className={"routenote" + (n.idea ? " routetip" : "")} key={i}>
                    {n.idea ? "💡" : "⚠"} {n.text}
                    {rates && n.detail && <small> · {n.detail}</small>}
                  </p>
                ))}
              </div>
            ))}
          </>
        )}
        {!board.legs.length && !setup && <Button variant="outline" onClick={onFleet}>Open fleet</Button>}
      </div>
    </Card>
  );
}

function jobOptions(cur?: string): { value: string; label: string }[] {
  const out = SHIP_JOBS.map((j) => ({ value: j, label: j }));
  if (cur && !SHIP_JOBS.includes(cur)) out.unshift({ value: cur, label: cur });
  if (cur) out.push({ value: CLEAR, label: "— not saying" });
  return out;
}

/** Where menu: the game's regions, plus at sea for one mid-crossing (build 79).
 *  A region is the honest answer for most ships — you lose track of which ocean
 *  the salvager is on, not which quay it's tied to — and an island is only
 *  really a place a ship *is* when it's running a route between two of them.
 *  Ships that recorded an island before this keep showing it. */
function placeOptions(
  regions: Record<string, string>,
  cur?: string
): { value: string; label: string }[] {
  // Cape Trelawney is one of these now: it has its own island tag, so it is
  // its own place to sail to as well.
  const out = [
    { value: "At sea", label: "At sea" },
    ...Object.values(regions).map((n) => ({ value: n, label: n })),
  ];
  if (cur && !out.some((o) => o.value === cur)) out.unshift({ value: cur, label: cur });
  if (cur) out.push({ value: CLEAR, label: "— not saying" });
  return out;
}

// Sorting the fleet (build 82) — a display order, never the stored one.
const SHIP_SORTS = [
  { key: "added", label: "Added" },
  { key: "name", label: "Name" },
  { key: "type", label: "Type" },
  { key: "where", label: "Where" },
] as const;
type ShipSort = (typeof SHIP_SORTS)[number]["key"];
const FLEET_SORT_KEY = "anno_fleet_sort";
/** Filtering by status (build 91). The bucket for ships you've said nothing
 *  about — they're still a group you'd want to pull up ("what haven't I told
 *  it about?"), so they get a chip rather than being unreachable. */
const NO_JOB = "__nojob";
const shipJob = (s: ShipItem) => (s.doing || "").trim() || NO_JOB;

/** Where a ship counts as being, for sorting: the region you left it in, or
 *  for a trader the island it loads at — a route has no single place. */
function shipPlace(s: ShipItem): string {
  return s.at || s.from || "";
}

function cmpShips(
  sort: ShipSort,
  a: { s: ShipItem; i: number },
  b: { s: ShipItem; i: number }
): number {
  // Sunk ships sit at the bottom whichever way you sort — they're a record,
  // not part of the fleet you're looking through.
  if (isGone(a.s) !== isGone(b.s)) return isGone(a.s) ? 1 : -1;
  if (sort === "added") return a.i - b.i;
  const key = (x: ShipItem) =>
    sort === "name" ? x.name : sort === "type" ? x.type || "" : shipPlace(x);
  const ka = key(a.s);
  const kb = key(b.s);
  // Ships you haven't said anything about go last, whichever way you sort —
  // they're the ones with nothing to compare, not the first thing to read.
  if (!ka !== !kb) return ka ? -1 : 1;
  return ka.localeCompare(kb) || a.s.name.localeCompare(b.s.name) || a.i - b.i;
}

// The fleet (build 75). A card of its own rather than island inventory: ships
// move, and the one you're looking for is the one you can't remember where you
// left. Name is the identity — it's what the game shows you — with the type
// suggested from the game's common ships and a free-text "doing" for the rest
// ("Rum: Manola → Crown Falls", "idle at Ditchwater", "expedition").
export function FleetCard({
  renamedShip, selected, onEdit, closeEditor,
  game,
  savedLabel,
  focus,
  onFocused,
  onReturn,
}: {
  game: Game;
  savedLabel: string;
  renamedShip?: (idx:number,name:string)=>void;
  selected?: number | null;
  onEdit?: (i:number)=>void;
  closeEditor?: ()=>void;
  /** A stored ship position the route board above asked us to open. */
  focus?: number | null;
  onFocused?: () => void;
  onReturn?: () => void;
}) {
  const {ask, dialog} = useActionDialog();
  const { data, addShip, setShip, removeShip } = useCompanion();
  const ships = data.ships || [];
  const islands = data.islands || [];
  const [draft, setDraft] = useState("");
  const [draftType, setDraftType] = useState("");
  // Which row is open for editing, by position. One at a time: the point of
  // build 81 is that the list reads as a list. Adding a ship does NOT open it —
  // the add row already took the two things worth typing.
  const [localEdit, setEditing] = useState<number | null>(null);
  const editing = selected === undefined ? localEdit : selected;
  // Rows by STORED position, so the route board can point at a hull whatever
  // the list is sorted or filtered by (build 82's rule: the display order is
  // never the stored one).
  const rowRefs = useRef<Record<number, HTMLDivElement | null>>({});
  // How the list is ordered on screen only (build 82). The stored order is
  // never touched, so every row keeps its real position — which is what the
  // edit and remove buttons work on. Remembered across visits, like the island
  // folds, and read after mount because localStorage isn't there on the server.
  const [sort, setSort] = useState<ShipSort>("added");
  useEffect(() => {
    const v = localStorage.getItem(FLEET_SORT_KEY);
    if (v && SHIP_SORTS.some((s) => s.key === v)) setSort(v as ShipSort);
  }, []);
  const sortBy = (k: ShipSort) => {
    setSort(k);
    try {
      localStorage.setItem(FLEET_SORT_KEY, k);
    } catch {}
  };
  // Which status the list is narrowed to, "" for all (build 91). Deliberately
  // NOT remembered across visits the way the sort is: a sort reorders the
  // fleet, a filter hides most of it, and coming back to a filtered list months
  // later reads as ships having gone missing.
  const [job, setJob] = useState("");
  const [query, setQuery] = useState("");
  const [fromRoute, setFromRoute] = useState(false);
  const edit = (i: number | null) => {
    if (i !== null && onEdit) return onEdit(i);
    if (i === null && closeEditor) return closeEditor();
    setEditing(i);
    setFromRoute(false);
  };
  useEffect(() => {
    if (focus == null) return;
    setJob("");
    setQuery("");
    setEditing(focus);
    setFromRoute(true);
    const t = setTimeout(() => {
      const row = rowRefs.current[focus];
      row?.querySelector<HTMLInputElement>(".shipname")?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "center" });
      onFocused?.();
    }, 0);
    return () => clearTimeout(t);
  }, [focus, onFocused]);
  const types = GAME_CONTENT[game].shipTypes;
  const regions = GAME_CONTENT[game].regionLabels;
  // Ship specialists follow the current save’s expansion settings.
  const socket = shipSocket(game);
  const shipItems = game==="anno117" && socket ? eligibleSocket(socket,data.popCfg?.romePacks??0) : socket;
  // One chip per status actually in use, in the menu's own order so the list
  // reads the same way the picker does; anything free-typed follows, and the
  // ships with no status go last.
  const jobCounts = (() => {
    const by = new Map<string, number>();
    for (const s of ships) by.set(shipJob(s), (by.get(shipJob(s)) || 0) + 1);
    const rank = (k: string) => {
      if (k === NO_JOB) return SHIP_JOBS.length + 1;
      const i = SHIP_JOBS.indexOf(k);
      return i < 0 ? SHIP_JOBS.length : i;
    };
    return [...by.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]));
  })();
  // Rows carry their stored position, so sorting can't send an edit to the
  // wrong ship. The row you have open stays on screen whatever the filter says
  // — changing a ship's status is the usual reason it stops matching, and a row
  // vanishing from under the tap that changed it reads as a bug.
  const term = query.trim().toLowerCase();
  const shown = ships
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => selected != null ? i === selected : i === editing || ((!job || shipJob(s) === job) &&
      [s.name, s.type, s.doing, s.at, s.from, s.to, s.a7sRoute, ...(s.cargo || []), ...(s.returnCargo || []), ...(s.items || [])]
        .some(v => v?.toLowerCase().includes(term))))
    .sort((a, b) => cmpShips(sort, a, b));
  const add = () => {
    if ((!draft.trim() && !draftType.trim()) || dupe) return;
    setQuery("");
    setJob("");
    addShip(draft, draftType);
    setDraft("");
    // The type stays: fleets come in batches of the same hull.
  };
  const known = new Set(ships.map((s) => s.name.trim().toLowerCase()));
  const dupe = !!draft.trim() && known.has(draft.trim().toLowerCase());
  // How many of each type, most first. Ships with no type counted together at
  // the end, so the tally still adds up to the fleet.
  const afloat = ships.filter((s) => !isGone(s));
  // Two ways off the list, counted apart: one is a loss, the other a decision.
  const gone = [
    [ships.filter(isLost).length, "lost"],
    [ships.filter(isRetired).length, "retired"],
  ]
    .filter(([n]) => n)
    .map(([n, w]) => `${n} ${w}`)
    .join(" · ");
  const typeCounts = (() => {
    const by = new Map<string, number>();
    // Ships off the fleet are off the tally: "how many clippers have I got"
    // means now, not counting the wrecks and the ones you sold.
    for (const s of afloat) {
      const t = (s.type || "").trim();
      by.set(t, (by.get(t) || 0) + 1);
    }
    return [...by.entries()].sort(
      (a, b) => (!a[0] ? 1 : 0) - (!b[0] ? 1 : 0) || b[1] - a[1] || a[0].localeCompare(b[0])
    );
  })();
  return (
    <Card className="card fleetBoard">
      {dialog}
      <div className="hd">
        {selected != null ? <>
          <Button variant="ghost" onClick={closeEditor}>← Back</Button>
          <PageTitle>{ships[selected]?.name}</PageTitle>
        </> : <><PageTitle>Ship Manifest</PageTitle>
        <span className="muted text-[12px]!">
          {ships.length
            ? `${afloat.length} ship${afloat.length === 1 ? "" : "s"}${gone ? ` · ${gone}` : ""}`
            : savedLabel}
        </span></>}
      </div>
      <div className="bd doc">
        {selected == null && <>
        <div className="plrow">
          <Suggest
            options={types}
            className="shiptype"
            aria-label="New ship type" placeholder="Ship type"
            value={draftType}
            onChange={(e) => setDraftType(e.target.value)}
          />
          <Input
            aria-label="New ship name" placeholder={draftType.trim() ? nextShipLabel(ships,draftType)+" · optional name" : "Ship name (optional)"}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") add();
            }}
          />
          <Button variant="primary"
            className="addShip"
            disabled={(!draft.trim() && !draftType.trim()) || dupe}
            title={dupe ? `You already have a ${draft.trim()}` : "Add it to the fleet"}
            onClick={add}
          >
            <Fa icon={faPlus} className="mr-1.5" />Add ship
          </Button>
        </div>
        {dupe && <p role="status">That ship name is already in use.</p>}
        {(ships.length > 1 || query) && <Input type="search" className="fleetSearch" value={query}
          aria-label="Search fleet" placeholder="Search ships, locations, cargo or items"
          onChange={e => setQuery(e.target.value)} />}
        {/* What you have, counted by type — the answer to "how many clippers
            have I got" without reading the list (build 83). */}
        {typeCounts.length > 0 && (
          <p className="fleetsum">
            {typeCounts.map(([t, n]) => (
              <span key={t || "?"}>
                {t || "No type"} ×{n}
              </span>
            ))}
          </p>
        )}
        {ships.length > 1 && (
          <div className="chips qfilter">
            <span className="muted fleetsortlbl">Sort by</span>
            {SHIP_SORTS.map((o) => (
              <Chip
                key={o.key}
                on={sort === o.key}
                title={
                  o.key === "added"
                    ? "The order you added them"
                    : o.key === "where"
                      ? "Which region they're in — a trader sorts by where it loads"
                      : `In order of ${o.label.toLowerCase()}`
                }
                onClick={() => sortBy(o.key)}
              >
                {o.label}
              </Chip>
            ))}
          </div>
        )}
        {/* Narrow the list to one status (build 91) — "show me the idle ones"
            is the question a manifest gets asked most. Only worth chips when
            there's more than one status to choose between — or a filter is on,
            since the last ship of a status changing job would otherwise take
            the row of chips away with it and strand you on an empty list. */}
        {(jobCounts.length > 1 || job) && (
          <div className="chips qfilter">
            <span className="muted fleetsortlbl">Show</span>
            <Chip
              on={job === ""}
              title="Every ship, whatever it's doing"
              onClick={() => setJob("")}
            >
              All {ships.length}
            </Chip>
            {jobCounts.map(([k, n]) => (
              <Chip
                key={k}
                on={job === k}
                title={
                  k === NO_JOB
                    ? "Ships you haven't said what they're doing"
                    : `Only the ships on ${k.toLowerCase()}`
                }
                onClick={() => setJob(job === k ? "" : k)}
              >
                {k === NO_JOB ? "Not saying" : k} {n}
              </Chip>
            ))}
          </div>
        )}
        {(job || query) && !shown.length && (
          <p className="muted">
            No matching ships.{" "}
            <Button variant="outline" className="linkbtn" onClick={() => { setJob(""); setQuery(""); }}>
              Show all
            </Button>
          </p>
        )}
        </>}
        {shown.map(({ s, i }) =>
          editing !== i ? (
            // Read view (build 81): a fleet is for scanning, so a ship is one
            // line of plain words until you ask to change it. Empty fields say
            // nothing rather than showing an empty box.
            <div
              className={
                "plitem shiprow shipread" +
                (isGone(s) ? " shipgone" : "") +
                (isLost(s) ? " shiplost" : "")
              }
              key={`${i}:${s.name}`}
              ref={(el) => {
                rowRefs.current[i] = el;
              }}
            >
              <Button
                className="shipsum"
                title={
                  isGone(s)
                    ? `${s.name} is off the fleet — press to put it back`
                    : `Edit ${s.name}`
                }
                onClick={() => edit(i)}
              >
                <b>{s.name}</b>
                {s.type && <span className="muted">{s.type}</span>}
                {!isGone(s) && s.a7sRoute && <span className="shipwhere">{s.a7sRoute}</span>}
                {s.doing && (
                  <span className="shipjob">
                    {isLost(s) ? "☠" : isRetired(s) ? "⚑" : s.doing === TRADE_JOB ? "🚢" : "⚓"}{" "}
                    {s.doing}
                  </span>
                )}
                {/* A ship at the bottom of the sea isn't anywhere and isn't
                    carrying anything, so a lost row says only what it was. The
                    route and hold are kept, and come back if you un-sink it. */}
                {isGone(s) ? null : s.doing === TRADE_JOB ? (
                  !s.a7sRoute && (s.from || s.to) && (
                    <span className="shipwhere">
                      🏝 {[s.from || "?",...s.via ?? [],s.to || "?"].join(" → ")}
                    </span>
                  )
                ) : (
                  s.at && <span className="shipwhere">🌍 {s.at}</span>
                )}
                {!isGone(s) &&
                  [...s.cargo ?? [],...s.returnCargo ?? []].map((c) => (
                    <Chip as="span" className="schip cargochip" key={c}>
                      <GoodIcon name={c} game={game} />
                      {c}
                    </Chip>
                  ))}
                {/* Socketed items (M11b) — kept apart from cargo: these are
                    the ship's slots, not its hold, so they show even on a
                    ship that isn't trading. */}
                {!isGone(s) &&
                  (s.items || []).map((n) => {
                    const it = shipItems ? itemIn(shipItems, n) : null;
                    return (
                      <span
                        className={
                          "chip schip cuitem" +
                          (it ? " rar" + it.r.replace(/\W+/g, "") : "")
                        }
                        title={it ? itemTitle(it) : undefined}
                        key={n}
                      >
                        🎖 {n}
                      </span>
                    );
                  })}
              </Button>
              <Button variant="ghost" className="plx" title={`Edit ${s.name}`} onClick={() => edit(i)}>
                ✎
              </Button>
              {/* One tap for the thing that happens in a hurry (build 87): a
                  ship goes down mid-session and you want it off the count
                  without opening the row and hunting the job menu. Tapping it
                  again puts the ship back — on its route if it still has one,
                  since that's the job whose details the row was hiding. */}
              <Button variant="ghost"
                className={"plx shipsink" + (isLost(s) ? " on" : "")}
                title={
                  isLost(s)
                    ? `${s.name} is marked lost — put it back in the fleet`
                    : `${s.name} was destroyed`
                }
                aria-pressed={isLost(s)}
                onClick={() =>
                  setShip(i, {
                    doing: !isLost(s)
                      ? DESTROYED
                      : // Back to its route if it still has one, since that's the
                        // job whose details the lost row was hiding.
                        s.from || s.to || (s.cargo || []).length
                        ? TRADE_JOB
                        : "",
                  })
                }
              >
                ☠
              </Button>
              <Button variant="ghost"
                className="plx"
                title={`Remove ${s.name} from the fleet`}
                onClick={() => ask({title:`Remove ${s.name} from the fleet?`, action:"Remove", submit:()=>{
                    removeShip(i);
                    edit(null);
                  }})}
              >
                ✕
              </Button>
            </div>
          ) : (
          <div
            className="plitem shiprow shipEditor"
            key={selected != null ? i : `${i}:${s.name}`}
            ref={(el) => {
              rowRefs.current[i] = el;
            }}
          >
            <div className="shipSection"><strong>Edit ship</strong>
              {fromRoute && <Button variant="outline" onClick={() => { edit(null); onReturn?.(); }}>Back to routes</Button>}
            </div>
            <Input
              className="shipname"
              defaultValue={s.name}
              aria-label={`Name of ship ${i + 1}`}
              title="What you called it in game"
              placeholder="Ship name"
              onFocus={e=>e.currentTarget.select()}
              onBlur={e=>{
                const name=e.currentTarget.value.trim();
                if (!name || ships.some((other,j)=>i!==j && other.name.toLowerCase()===name.toLowerCase())) {
                  e.currentTarget.value=s.name;
                  return;
                }
                if (name!==s.name) {
                  setShip(i,{name});
                  renamedShip?.(i,name);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            <Suggest
              options={types}
              className="shiptype"
              placeholder={types.length ? "type…" : "type… e.g. trireme"}
              defaultValue={s.type || ""}
              aria-label={`Type of ${s.name}`}
              title="Which ship it is. Free text — the list is only the common ones."
              onBlur={(e) => setShip(i, { type: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            {fromRoute && s.doing !== TRADE_JOB && (
              <Button variant="outline" onClick={() => setShip(i, { doing: TRADE_JOB })}>
                Set job to Trade route
              </Button>
            )}
            <Dropdown
              className="shipdoing"
              ariaLabel={`What ${s.name} is doing`}
              title="What it's on. Nothing here means you haven't said."
              placeholder="Choose job"
              value={s.doing || ""}
              onChange={(v) => setShip(i, { doing: v === CLEAR ? "" : v })}
              options={jobOptions(s.doing)}
            />
            {/* A trade route is the one job with a real manifest: which two
                islands it runs between and what it carries (build 79).
                Everything else answers with a region, which is the thing you
                actually lose track of. Switching back and forth keeps both —
                nothing is thrown away when the job changes. */}
            {(s.doing || "") === TRADE_JOB ? (
              <>
                <strong className="shipSection">Route and cargo</strong>
                {/* Typed, not picked (build 81): plenty of routes run to a
                    neutral trader's harbour or another player, not to an
                    island of yours. Your islands are suggested; anything else
                    you can just write. */}
                <Suggest
                  options={islands}
                  className="shipfrom"
                  placeholder="Load at"
                  defaultValue={s.from || ""}
                  aria-label={`Where ${s.name} loads`}
                  title="Where it loads — one of your islands, a neutral trader, anyone."
                  onBlur={(e) => setShip(i, { from: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />
                <span className="shiparrow" aria-hidden="true">
                  →
                </span>
                <Suggest
                  options={islands}
                  className="shipto"
                  placeholder="Deliver to"
                  defaultValue={s.to || ""}
                  aria-label={`Where ${s.name} delivers`}
                  title="Where it delivers — one of your islands, a neutral trader, anyone."
                  onBlur={(e) => setShip(i, { to: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />
                {game==="anno1800" && s.cargo?.includes("Local Mail") && <p>{mailFlight(data,s)}</p>}
                {!!s.returnCargo?.length && <p>Return to {s.from} · {s.returnCargo.join(" + ")}</p>}
                {/* One run usually hauls several goods, so cargo is a list of
                    chips with the good's picture on each — tap one to take it
                    off (build 80). */}
                {(s.cargo || []).map((c) => (
                  <Chip
                    key={c}
                    className="schip cargochip"
                    title={`${c} — press to take it off the run`}
                    onClick={() =>
                      setShip(i, { cargo: (s.cargo || []).filter((x) => x !== c) })
                    }
                  >
                    <GoodIcon name={c} game={game} />
                    {c} ✕
                  </Chip>
                ))}
                {(() => {
                  const carried = new Set((s.cargo || []).map((c) => c.toLowerCase()));
                  const opts = (game==="anno1800" && airshipType(s.type)
                    ? ["Local Mail",...GOOD_NAMES_BY_GAME[game]] : GOOD_NAMES_BY_GAME[game])
                    .filter((g) => !carried.has(g.toLowerCase()))
                    .map((g) => ({ value: g, label: g }));
                  return opts.length ? (
                    <Dropdown
                      className="shipcargo"
                      ariaLabel={`What ${s.name} is carrying`}
                      title="What's in the hold. Add as many goods as the run carries."
                      placeholder="Add cargo"
                      value=""
                      onChange={(v) => setShip(i, { cargo: [...(s.cargo || []), v] })}
                      options={opts}
                    />
                  ) : null;
                })()}
              </>
            ) : (
              <Dropdown
                className="shipat"
                ariaLabel={`Where ${s.name} is`}
                title="Which region you left it in — the thing you forget. Put it on a trade route and it asks for the two islands instead."
                placeholder="Location"
                value={s.at || ""}
                onChange={(v) => setShip(i, { at: v === CLEAR ? "" : v })}
                options={placeOptions(regions, s.at)}
              />
            )}
            {/* What's socketed aboard (M11b) — every ship has slots, whatever
                its job, so this sits outside the trade-route fork. Tap a chip
                to take the item out; the picker groups by rarity and puts the
                effect on the hover, since the name alone rarely says. */}
            {shipItems && (
              <>
                <strong className="shipSection">Equipped items</strong>
                {(s.items || []).map((n) => {
                  const it = itemIn(shipItems, n);
                  return (
                    <Chip
                      key={n}
                      className={
                        "schip cuitem" +
                        (it ? " rar" + it.r.replace(/\W+/g, "") : "")
                      }
                      title={
                        (it ? itemTitle(it) + " — " : "") + "press to take it off the ship"
                      }
                      onClick={() =>
                        setShip(i, { items: (s.items || []).filter((x) => x !== n) })
                      }
                    >
                      🎖 {n} ✕
                    </Chip>
                  );
                })}
                {(() => {
                  const aboard = new Set((s.items || []).map((n) => n.toLowerCase()));
                  const byRarity = new Map<string, { value: string; label: string; title?: string }[]>();
                  for (const it of shipItems.items) {
                    if (aboard.has(it.n.toLowerCase())) continue;
                    const g = byRarity.get(it.r) || [];
                    g.push({ value: it.n, label: it.n, title: it.fx });
                    byRarity.set(it.r, g);
                  }
                  return byRarity.size ? (
                    <Dropdown
                      className="shipcargo"
                      ariaLabel={`Items socketed in ${s.name}`}
                      title="Who's socketed aboard — captains, navigators, ship items."
                      placeholder="Add item"
                      value=""
                      onChange={(v) => setShip(i, { items: [...(s.items || []), v] })}
                      // Build 166: best level first, like the island pickers.
                      options={[...byRarity.entries()]
                        .sort(([a], [b]) => shipRank(b) - shipRank(a))
                        .map(([r, options]) => ({
                        group: r,
                        // Build 167: the heading wears its level's colour.
                        color: RARITY_COLOR[r],
                        options: options.sort((a, b) => a.label.localeCompare(b.label)),
                      }))}
                    />
                  ) : null;
                })()}
              </>
            )}
            <Button variant="outline"
              className="linkbtn shipdone"
              title="Done — back to the list"
              onClick={() => { edit(null); if (fromRoute) onReturn?.(); }}
            >
              ✓ Done
            </Button>
            <Button variant="ghost"
              className="plx"
              title={`Remove ${s.name} from the fleet`}
              onClick={() => ask({title:`Remove ${s.name} from the fleet?`, action:"Remove", submit:()=>{
                  removeShip(i);
                  edit(null);
                }})}
            >
              ✕
            </Button>
          </div>
          )
        )}
        {!ships.length && (
          <Empty className="empty">
            No ships yet. Add the ones you keep losing track of — traders on routes, the salvager,
            whatever is off on an expedition.
          </Empty>
        )}
      </div>
    </Card>
  );
}
