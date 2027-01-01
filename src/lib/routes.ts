// The route board (build 133) — every trade run you have going, in one list,
// with the mess called out.
//
// The app already had both halves of the trade story and showed neither of
// them whole. Ticked links (`islandLinks`) hang off ledger rows on the Islands
// card; ship routes (a ship whose job is Trade route, with from/to/cargo) hang
// off ship rows on the Ships card. TrackerView merges the two into one `flows`
// list for `applyTrade` — and then throws the merged view away. So there was
// nowhere that answered "what am I actually running, and with what?", which is
// exactly the question you lose track of.
//
// This is a PURE VIEW, like `suggestTrades`: it stores nothing and mutates
// nothing. Everything it reports is derived from the links, the ships and the
// POST-`applyTrade` ledgers, which is why the numbers here agree with the ones
// on the island rows — they ARE those numbers, read back off `imp`/`exp`.
//
// Two kinds of finding, counted apart:
//   - ISSUES (⚠) — something is wrong or stale: a flow with no hull, two hulls
//     duplicating one good, a destination that now makes its own, an island
//     that no longer exists, more goods than the hold has slots, a trader that
//     never said what or where.
//   - IDEAS (💡) — nothing is broken, but a hull could be freed: two ships on
//     one leg whose cargo fits in one of them.
//
// Everything is matched case-insensitively on island and good names, the same
// rule `applyTrade` and `suggestTrades` use, because these names are typed by
// hand in three different places.

import { neutralTrader } from "./traderStops";
import { collectionPorts } from "./distributionPorts";
import type { LedgerRow, TradeFlow } from "./ledger";
import { availableCarrier, cargoSlots } from "./shipping";
export { availableCarrier } from "./shipping";
import { fleetTimes, lapKey, lapPorts } from "./routeTiming";
import { lapEstimate } from "./tradeHistory";
import type { ShipItem } from "./store";

const norm = (s: string | undefined) => (s || "").trim().toLowerCase();
const EPS = 1e-9;

export type RouteNoteKind =
  /** Goods are linked along this leg but no ship is carrying them. */
  | "no-ship"
  /** Two or more ships on this leg carry the same good. */
  | "duplicate"
  /** The destination makes enough of the good itself — a route left running. */
  | "covered"
  /** An end of the leg isn't an island you hold (renamed, or dropped). */
  | "orphan"
  /** More distinct goods than the hull has cargo slots. */
  | "overloaded"
  /** A good is on the run but nothing is spare at the source to send. */
  | "empty"
  /** A trader that hasn't said what it carries. */
  | "no-cargo"
  /** A trader that hasn't said where it runs. */
  | "no-route"
  /** Hulls standing idle while a leg goes uncarried. */
  | "idle"
  /** The timed hulls on this run can't move what it has to move. */
  | "short"
  /** IDEA: these ships' cargo fits in one of them. */
  | "merge"
  | "swap";

export interface RouteNote {
  kind: RouteNoteKind;
  text: string;
  detail?: string;
  /** A suggestion rather than a fault — counted and tinted apart. */
  idea?: boolean;
}

/** One ship running a leg, carrying its stored position so a tap can open it
 *  in the fleet list (the list sorts, the store doesn't — build 82's rule). */
export interface RouteShipRef {
  timingKey?: string;
  stops?: string[];
  name: string;
  type?: string;
  /** Its cargo on this leg, in the order it was typed. */
  goods: string[];
  returnGoods?: string[];
  /** Cargo slots for its type, when the game knows the hull. */
  holds?: number;
  /** Minutes for one lap of the run, as timed in game (build 135). */
  rt?: number;
  measured?: boolean;
  via?: string[];
  /** Gold a minute it costs to keep, when the game knows the hull (build 136). */
  upkeep?: number;
  /** What it can actually shift, t/min — `holds × slotTons ÷ rt`. Needs both
   *  a known hull and a lap time, so it's absent until the run is timed. */
  moves?: number;
  /** Ledger demand per lap, only when cargo can be attributed to this ship. */
  load?: { tons: number; slots: number; percent: number };
  /** Position in the stored `ships` array. */
  idx: number;
}

export interface RouteGood {
  good: string;
  /** t/min actually moving, read off the source row's `exp` — absent when the
   *  source has no ledger (an island you don't hold) or nothing was spare. */
  tpm?: number;
  /** What the destination wants it FOR (build 137). `pop` is a good residents
   *  eat, ranked by the game's own category (1800 need < want < lifestyle,
   *  117's supply bands); `industry` feeds factories there; `build` is a
   *  construction material — the one kind whose lateness costs time rather
   *  than population. Unknown on a packless game, and on an island you don't
   *  hold, where there is no ledger to ask. */
  urgency?: "pop" | "industry" | "build";
  /** The game's own word for a `pop` good's category — "need", "want", … */
  catLbl?: string;
  /** Recorded as a ticked link on the source's ledger row. */
  linked: boolean;
  /** Names of the ships carrying it on this leg. */
  ships: string[];
}

export interface RouteLeg {
  directSale?: string;
  from: string;
  to: string;
  goods: RouteGood[];
  ships: RouteShipRef[];
  notes: RouteNote[];
  /** t/min this run has to shift: its goods' figures added up. */
  needed: number;
  /** t/min its timed hulls can shift between them. 0 when none are timed. */
  capacity: number;
  /** Hulls on the run with no lap time yet — until this is empty, `capacity`
   *  is a floor rather than the answer, so nothing is called short. */
  untimed: string[];
}

export interface RouteBoard {
  legs: RouteLeg[];
  /** Findings that belong to no leg — traders with nothing filled in, and the
   *  idle-hulls nudge. */
  loose: RouteNote[];
  issues: number;
  ideas: number;
}

// Keep directional legs for ledger calculations. In lists, put a return
// delivery on the carrier's own row and keep genuinely unassigned goods.
export function routeCards(board:RouteBoard) {
  const carriers=new Map(board.legs.flatMap(l=>l.ships.map(s=>[s.name,{leg:l,ship:s}] as const)));
  return board.legs.flatMap(leg=>{
    const goods=leg.goods.filter(g=>!g.ships.length || !g.ships.every(name=>{
      const item=carriers.get(name);
      return item && norm(item.leg.from)===norm(leg.to) && norm(item.leg.to)===norm(leg.from) &&
        item.ship.returnGoods?.some(x=>norm(x)===norm(g.good));
    }));
    if (goods.length===leg.goods.length) return [leg];
    return goods.length || leg.ships.length ? [{...leg,goods}] : [];
  });
}

export function carries(s:ShipItem,from:string,to:string,good:string) {
  if (s.doing==="Destroyed" || s.doing==="Decommissioned") return false;
  const match=(v:string)=>norm(v)===norm(good);
  return !!((norm(s.from)===norm(from) && (norm(s.to)===norm(to) || s.via?.some(n=>norm(n)===norm(to))) && s.cargo?.some(match)) ||
    (norm(s.to)===norm(from) && norm(s.from)===norm(to) && s.returnCargo?.some(match)));
}

export interface RouteBoardInput {
  game?: import("./games").Game;
  setups?: Record<string, import("./islandSetup").IslandSetup>;
  hubFor?: (good:string)=>string|undefined;
  /** Ticked links — `islandLinks`, the same rows `applyTrade` is fed. */
  links: TradeFlow[];
  ships: ShipItem[];
  /** The islands you hold, for spotting a leg that names one you don't. */
  islands: string[];
  /** POST-`applyTrade` ledgers, keyed by island name. Feed the same object the
   *  island cards render, never raw ones: the tonnages here are read off the
   *  `imp`/`exp` chips trade wrote, and "makes its own" has to be able to tell
   *  local production from what a route delivered. */
  ledgers: Record<string, LedgerRow[]>;
  /** Cargo slots by ship type — `GameContent.shipHolds`. Absent (or a type
   *  that isn't in it) means no hold check for that ship, which is the honest
   *  answer for a hull we have no number for. */
  holds?: Record<string, number>;
  /** Tons one cargo slot holds — `GameContent.slotTons`. Without it (or
   *  without `holds`) a run can't be sized, and no capacity is worked out. */
  slotTons?: number;
  /** Upkeep by ship type — `GameContent.shipUpkeep`. Decides WHICH hull a
   *  consolidation keeps; without it the biggest hold is kept instead. */
  upkeeps?: Record<string, number>;
  /** The `doing` value that means "this is a trader". */
  tradeJob: string;
  /** Statuses that take a ship off the fleet — a sunk trader isn't a route
   *  with a missing hull, it's a wreck. */
  gone?: string[];
}

/** A leg's identity: direction matters, case doesn't. */
const legKey = (from: string, to: string) => `${norm(from)}\u0000${norm(to)}`;

// Build only the indexes touched by this board. A single source can
// feed several destinations, and each row also supplies urgency and load.
function ledgerLookup(ledgers: RouteBoardInput["ledgers"]) {
  const ports = new Map(Object.entries(ledgers).map(([name, rows]) => [norm(name), rows]));
  const indexed = new Map<string, Map<string, LedgerRow>>();
  return (island: string, good: string) => {
    const key = norm(island);
    let rows = indexed.get(key);
    if (!rows) {
      rows = new Map((ports.get(key) ?? []).map(row => [norm(row.name), row]));
      indexed.set(key, rows);
    }
    return rows.get(norm(good));
  };
}

/** What actually sails: the source row's exports to this destination. Several
 *  flows can share a leg (a link AND a ship, or two ships), and `applyTrade`
 *  records one `exp` entry each, so they sum. */
function movedOn(r: LedgerRow | undefined, to: string): number | undefined {
  if (!r?.exp) return undefined;
  const want = norm(to);
  let total = 0;
  let found = false;
  for (const e of r.exp)
    if (norm(e.to) === want) {
      total += e.tpm;
      found = true;
    }
  return found ? total : undefined;
}

/** Does the destination make enough of this itself, without the route?
 *
 *  Deliberately strict, because `applyTrade` legitimately dumps a spare
 *  surplus on an island with no tracked consumer at all (the cotton-to-Cape-
 *  Trelawney case in its own docs) and that must NOT read as a stale route.
 *  So this says yes only when the island really PRODUCES the good — local
 *  production above zero — and that production already covers its local use.
 *  An island that re-exports the good is a relay, not a dead end, so it is
 *  never flagged either. */
function coversItsOwn(r: LedgerRow | undefined): boolean {
  if (!r) return false;
  const exported = (r.exp || []).reduce((a, e) => a + e.tpm, 0);
  if (exported > EPS) return false;
  const imported = (r.imp || []).reduce((a, e) => a + e.tpm, 0);
  const local = r.produced - imported;
  // `used` is local use only here, since nothing is exported.
  return local > EPS && local - r.used >= -EPS;
}

/** What the far end wants a good FOR, read off ITS row — the destination is
 *  the end that cares. A good residents eat is `pop`; a final nobody eats is a
 *  construction material; anything else feeds a factory there.
 *
 *  `rank` orders urgency for advice: population goods first, by the game's own
 *  category (a need above a want), then industry, then construction last. That
 *  last place is the whole point — a building that waits costs time, a
 *  resident that goes without costs population. */
function urgencyOf(destination: LedgerRow | undefined, source: LedgerRow | undefined): { urgency: RouteGood["urgency"]; catLbl?: string; rank: number } {
  // A good's nature is the good's, not the island's — Bread is a need
  // wherever it lands. That matters here because a row created purely by an
  // arrival (`ensureRow` in applyTrade, for a good the destination neither
  // makes nor uses) carries no classification at all, which is exactly the
  // case a trade run is most likely to be. The source made the thing, so its
  // row knows what it is; fall back to that rather than shrugging.
  const r = pickClassified(destination) ?? pickClassified(source);
  if (!r) return { urgency: undefined, rank: 50 };
  if (r.cat !== undefined)
    return {
      urgency: "pop",
      ...(r.catLbl ? { catLbl: r.catLbl } : {}),
      // Categories are small integers in both packs, so they slot in ahead of
      // everything else without colliding.
      rank: r.cat,
    };
  if (r.final) return { urgency: "build", rank: 90 };
  return { urgency: "industry", rank: 60 };
}

/** A row only speaks for a good's nature if it actually says something. */
const pickClassified = (r: LedgerRow | undefined) =>
  r && (r.cat !== undefined || r.final) ? r : undefined;

/** "Beer (a need)" — how a good is named when urgency is the point. */
const withCat = (g: RouteGood) =>
  g.catLbl ? `${g.good} (a ${g.catLbl})` : g.urgency === "build" ? `${g.good} (construction)` : g.good;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Tonnages in prose: two decimals at most, and no trailing zeroes. */
const round = (n: number) => String(Math.round(n * 100) / 100);
const list = (xs: string[]) =>
  xs.length <= 1
    ? xs.join("")
    : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;

// With one slot per good, the shortest time to fill any allocation
// limits the lap. Only adding a slot to that bottleneck can raise the limit.
export function maxLapSeconds(rates: number[], holds: number, tons: number) {
  if (!rates.length || holds < rates.length) return 0;
  const slots = rates.map(() => 1);
  for (let used = rates.length; used < holds; used++) {
    const tightest = rates.reduce((best, rate, i) =>
      rate / slots[i] > rates[best] / slots[best] ? i : best, 0);
    slots[tightest]++;
  }
  return Math.floor(Math.min(...rates.map((rate, i) => slots[i] * tons * 60 / rate)) + EPS);
}

/** Every run you have going, with what's wrong with it.
 *
 *  Legs come from two places and are keyed the same way: a ticked link makes a
 *  leg, and so does a ship with both ends filled in — including one with no
 *  cargo yet, because a trader that has said where but not what is precisely
 *  the sort of half-finished thing this board exists to surface. */
export function routeBoard(input: RouteBoardInput): RouteBoard {
  const { links = [], ships = [], islands = [], ledgers = {}, tradeJob, slotTons } = input;
  const upkeeps = new Map(
    Object.entries(input.upkeeps || {}).map(([k, v]) => [norm(k), v] as const)
  );
  const gone = new Set((input.gone || []).map(norm));
  const holds = new Map(Object.entries(input.holds || {}).map(([k, v]) => [norm(k), v]));
  const hubs=new Set(collectionPorts(ships).map(norm));
  const idleShips = ships.filter(availableCarrier);
  const spare = idleShips.flatMap(s => {
    const size = holds.get(norm(s.type));
    const cost = upkeeps.get(norm(s.type));
    return size && cost !== undefined ? [{ ship: s, size, cost }] : [];
  }).sort((a, b) => a.cost - b.cost || b.size - a.size);
  const held = new Map(islands.map((n) => [norm(n), n]));
  // Prefer the island list's spelling for a name typed three different ways.
  const display = (n: string) => held.get(norm(n)) || n.trim();

  type Draft = {
    from: string;
    to: string;
    goods: Map<string, { good: string; linked: boolean; ships: string[] }>;
    ships: RouteShipRef[];
  };
  const legs = new Map<string, Draft>();
  const leg = (from: string, to: string) => {
    const k = legKey(from, to);
    let d = legs.get(k);
    if (!d)
      legs.set(k, (d = { from: display(from), to: display(to), goods: new Map(), ships: [] }));
    return d;
  };
  const addGood = (d: Draft, good: string, via: "link" | string) => {
    const k = norm(good);
    if (!k) return;
    let g = d.goods.get(k);
    if (!g) d.goods.set(k, (g = { good: good.trim(), linked: false, ships: [] }));
    if (via === "link") g.linked = true;
    else if (!g.ships.includes(via)) g.ships.push(via);
  };

  for (const l of links) {
    if (!l?.good || !l.from || !l.to) continue;
    addGood(leg(l.from, l.to), l.good, "link");
    if (l.a7sVia) addGood(leg(l.from, l.to), l.good, l.a7sVia.carrier);
  }

  const loose: RouteNote[] = [];
  const idlers = idleShips.length;
  const sharedTime = fleetTimes(ships.filter(s=>s && !gone.has(norm(s.doing))), input.setups);
  ships.forEach((s, idx) => {
    if (!s?.name) return;
    const job = (s.doing || "").trim();
    if (gone.has(norm(job))) return;
    const isTrader = norm(job) === norm(tradeJob);
    const cargo = (s.cargo || []).filter((g) => norm(g));
    const ends = !!(s.from && s.to);
    if (!ends) {
      // Only a declared trader is missing something by having no route — a
      // frigate is not a broken trade run.
      if (isTrader)
        loose.push({
          kind: "no-route",
          text: `${s.name} says ${tradeJob} but hasn't said where it runs${
            cargo.length ? ` — it's carrying ${list(cargo)}` : ""
          }.`,
        });
      return;
    }
    // from/to are filled in, so this ship IS a run whatever its job says.
    for (const pickup of s.collection?.pickups?.slice(1) ?? [])
      for(const good of pickup.goods) addGood(leg(pickup.from,s.to!),good,s.name);
    const d = leg(s.from!, s.to!);
    const hold = holds.get(norm(s.type));
    const rt = Number(s.rt) > 0 ? Number(s.rt) : sharedTime(s) ?? lapEstimate(s.observed)?.mean;
    // What a lap is worth: a full hold, delivered once per lap. Needs the hull
    // size, the game's tons-per-slot and a lap time — any one missing and the
    // run simply isn't sized rather than being sized on a guess.
    const moves =
      hold !== undefined && rt !== undefined && slotTons ? (hold * slotTons) / rt : undefined;
    // Additional deliveries use existing links, just like imported loops.
    // Only the last island owns the hull, so capacity is counted once.
    const via = cargo.length===1 ? s.via?.filter(to=>{
      const other=legs.get(legKey(s.from!,to));
      if (!other?.goods.get(norm(cargo[0]))?.linked) return false;
      addGood(other,cargo[0],s.name);
      return true;
    }) : undefined;
    d.ships.push({
      timingKey: lapKey(s, input.setups), stops: lapPorts(s, input.setups),
      ...(via?.length ? {via} : {}),
      name: s.name,
      ...(s.type ? { type: s.type } : {}),
      goods: cargo,
      ...(s.returnCargo?.length && {returnGoods:s.returnCargo}),
      ...(hold === undefined ? {} : { holds: hold }),
      ...(rt === undefined ? {} : { rt }),
      ...(!s.rt && rt ? { measured: true } : {}),
      ...(moves === undefined ? {} : { moves }),
      ...(upkeeps.has(norm(s.type)) ? { upkeep: upkeeps.get(norm(s.type)) } : {}),
      idx,
    });
    for (const g of cargo) addGood(d, g, s.name);
    // The same hull unloads before collecting its return goods. Attribute
    // the reverse flow without giving the planner a second copy of the ship.
    for (const g of s.returnCargo ?? []) addGood(leg(s.to!, s.from!), g, s.name);
  });

  const rowOf = ledgerLookup(ledgers);
  const trader = (name:string) => (input.game ?? "anno1800")==="anno1800" && !held.has(norm(name))
    ? neutralTrader(name) : undefined;
  const out: RouteLeg[] = [];
  for (const d of legs.values()) {
    const directSale = trader(d.to);
    const notes: RouteNote[] = [];
    const ranks = new Map<string, number>();
    const goods: RouteGood[] = [...d.goods.values()]
      .sort((a, b) => a.good.localeCompare(b.good))
      .map((g) => {
        const source = rowOf(d.from, g.good);
        // Sales have no receiving island ledger from which to infer a rate.
        const tpm = directSale ? undefined : movedOn(source, d.to);
        const u = urgencyOf(rowOf(d.to, g.good), source);
        ranks.set(g.good, u.rank);
        return {
          good: g.good,
          ...(tpm === undefined ? {} : { tpm }),
          ...(u.urgency ? { urgency: u.urgency } : {}),
          ...(u.catLbl ? { catLbl: u.catLbl } : {}),
          linked: g.linked,
          ships: g.ships,
        };
      });

    // Goods worst-first by urgency (build 137), for the notes that have to
    // choose between them: what to drop when the hold is too small, and what
    // is really at stake when the run can't keep up. A–Z within a rank, so the
    // advice is stable.
    const byUrgency = [...goods].sort(
      (a, b) =>
        ranks.get(a.good)! - ranks.get(b.good)! ||
        a.good.localeCompare(b.good)
    );
    const dispensable = [...byUrgency].reverse();

    // --- an end that isn't yours any more -------------------------------
    const lost = [d.from, d.to].filter((n) => !held.has(norm(n)) && !trader(n));
    if (lost.length)
      notes.push({
        kind: "orphan",
        text:
          lost.length === 2
            ? `Neither ${d.from} nor ${d.to} is on your island list — renamed, or a trader's port?`
            : `${lost[0]} isn't on your island list — renamed, or a trader's port?`,
      });

    // --- goods with nobody carrying them --------------------------------
    const uncarried = goods.filter((g) => !g.ships.length).map((g) => g.good);
    if (uncarried.length)
      notes.push({ kind: "no-ship", text: `No ship · ${list(uncarried)}` });

    // --- a trader here that never said what it carries ------------------
    for (const s of d.ships)
      if (!s.goods.length)
        notes.push({ kind: "no-cargo", text: `${s.name} runs this leg but hasn't said what it carries.` });

    // --- two hulls on the same good -------------------------------------
    const doubled = goods.filter((g) => g.ships.length > 1);
    for (const g of doubled)
      notes.push({
        kind: "duplicate",
        text: `${g.good} is carried by ${list(g.ships)} — two hulls on one good.`,
      });

    // --- on the run, but not moving -------------------------------------
    // The source has nothing spare, so the slot is spent on nothing. One note
    // for the whole leg however many goods are stuck, because early on a lot
    // of runs are set up before production is — that should be a line, not a
    // wall. A good with no figure at all (an island you don't hold, so there
    // is no ledger to ask) is not the same as one measured at zero.
    const idle = goods.filter((g) => g.tpm !== undefined && g.tpm <= EPS).map((g) => g.good);
    if (idle.length)
      notes.push({
        kind: "empty",
        text: `${list(idle)} ${idle.length === 1 ? "is" : "are"} on this run but not moving — nothing spare at ${d.from} to send.`,
      });

    // --- the destination makes its own now ------------------------------
    const stale = directSale || hubs.has(norm(d.to)) ? [] : goods.filter(g => norm(input.hubFor?.(g.good))!==norm(d.to) &&
      coversItsOwn(rowOf(d.to,g.good))).map(g=>g.good);
    if (stale.length)
      notes.push({
        kind: "covered",
        text: `${d.to} makes enough ${list(stale)} of its own — this run may have outlived itself.`,
      });

    // --- more goods than slots ------------------------------------------
    for (const s of d.ships)
      if (s.holds !== undefined && s.goods.length > s.holds) {
        // Which to drop: the least urgent goods aboard, as many as it is over
        // by. A good moving nothing goes first whatever it is — dropping that
        // costs nothing at all.
        const aboard = dispensable.filter((g) => g.ships.includes(s.name));
        const cut = [
          ...aboard.filter((g) => g.tpm !== undefined && g.tpm <= EPS),
          ...aboard.filter((g) => !(g.tpm !== undefined && g.tpm <= EPS)),
        ].slice(0, s.goods.length - s.holds);
        notes.push({
          kind: "overloaded",
          text:
            `${s.name} carries ${plural(s.goods.length, "good")} but ${
              s.type
            } has ${plural(s.holds, "cargo slot")} — a slot holds one good.` +
            (cut.length ? ` Drop ${list(cut.map(withCat))}.` : ""),
        });
      }

    // --- is there enough hull on this run? (build 135) -------------------
    //
    // `needed` is what the ledger says has to cross: the goods' own figures,
    // which are already net of everything else moving. `capacity` is a full
    // hold per lap, per timed hull.
    //
    // A shortfall is only CLAIMED when every hull on the run has been timed —
    // otherwise capacity is a floor, and calling a run short because you
    // hadn't got round to timing the second ship would be crying wolf. The
    // untimed ones are reported instead, and the card asks for their times.
    // A charter or another leg of a loop carries its own cargo. Don't
    // charge that tonnage to a timed hull sharing the same island pair.
    const sizedGoods = goods.filter(g => !g.ships.length || d.ships.some(s => g.ships.includes(s.name)));
    // Reuse the same rate for total demand, each trial lap and ship loads.
    const ratesByGood = new Map(sizedGoods.map(g => {
      let rate = g.tpm ?? 0;
      for (const ship of d.ships) {
        if (!ship.via || !ship.goods.some(name => norm(name) === norm(g.good))) continue;
        const source = rowOf(d.from, g.good);
        for (const stop of ship.via) rate += movedOn(source, stop) ?? 0;
      }
      return [g, rate] as const;
    }));
    const sizedRate = (g: RouteGood) => ratesByGood.get(g)!;
    const needed = sizedGoods.reduce((sum, g) => sum + sizedRate(g), 0);
    const capacity = d.ships.reduce((a, sh) => a + (sh.moves ?? 0), 0);
    const untimed = d.ships.filter((sh) => sh.moves === undefined).map((sh) => sh.name);
    const slotsFor = (minutes: number) => sizedGoods.reduce((sum, g) =>
      sum + cargoSlots(sizedRate(g), minutes, slotTons!), 0);
    const lap = d.ships[0]?.rt;
    const shortText = `Demand not met. Add ${d.ships.length === 1 ? "a second" : "another"} ship or more slots.`;
    if (slotTons && lap && !untimed.length && d.ships.every(sh => sh.rt === lap) &&
        capacity + EPS >= needed) {
      const slots = slotsFor(lap);
      const available = d.ships.reduce((sum, sh) => sum + (sh.holds || 0), 0);
      if (slots > available) notes.push({
        kind: "short",
        text: shortText,
        detail: `${slots} slots needed · ${available} available`,
      });
    }
    if (!untimed.length && d.ships.length && needed > EPS && capacity + EPS < needed) {
      const gap = needed - capacity;
      // Another hull like the best one already on the run is the concrete
      // answer — "you need more tonnage" is not something you can act on.
      const best = [...d.ships].sort((a, b) => (b.moves || 0) - (a.moves || 0))[0];
      const more = best?.moves && best.holds && lap && d.ships.every(sh => sh.rt === lap)
        ? Math.ceil((slotsFor(lap) - d.ships.reduce((n, sh) => n + (sh.holds || 0), 0)) / best.holds)
        : 0;
      // What a shortfall actually costs depends on what is on the run. Goods
      // residents eat hurt the population; a late construction material only
      // slows building down. Saying which it is stops the board treating a
      // stalled brick run as an emergency — and stops it burying a real one.
      const popGoods = byUrgency.filter((g) => g.urgency === "pop");
      const stake = popGoods.length
        ? list(popGoods.map(withCat))
        : byUrgency.some((g) => g.urgency === "build") ? "Slower construction" : "";
      notes.push({
        kind: "short",
        text: shortText,
        detail: [
          `${round(gap)} t/min short`,
          more ? plural(more, `more ${best.type || "ship"}`, `more ${best.type || "ship"}s`) : "",
          stake,
        ].filter(Boolean).join(" · "),
      });
    }

    // A shared good has no recorded split. Never count its full rate on
    // both ships or infer a replacement for an incomplete manifest.
    if (slotTons && !untimed.length && !lost.length) {
      for (const sh of d.ships) {
        const cargo = goods.filter(g => g.ships.includes(sh.name));
        if (!cargo.length || cargo.length !== sh.goods.length ||
            cargo.some(g => g.tpm === undefined || g.ships.length !== 1)) continue;
        const rates = cargo.map(sizedRate);
        const tons = rates.reduce((a, rate) => a + rate * sh.rt!, 0);
        const slots = rates.reduce((a, rate) => a + cargoSlots(rate, sh.rt!, slotTons), 0);
        sh.load = { tons, slots, percent: 100 * tons / (sh.holds! * slotTons) };
        if (notes.length || sh.upkeep === undefined || d.ships.length !== 1 ||
            sh.goods.length !== goods.length || ships[sh.idx].returnCargo?.length || ships[sh.idx].a7sRoute) continue;
        const alternative = spare.find(c => c.cost < sh.upkeep! && c.size >= slots);
        if (!alternative) continue;
        const seconds = maxLapSeconds(rates, alternative.size, slotTons);
        if (!seconds) continue;
        const limit = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
        notes.push({
          kind: "swap", idea: true,
          text: `Time idle ${alternative.ship.name} (${alternative.ship.type}) on this run. ` +
            `It can replace ${sh.name} if a round trip including loading takes ${limit} or less. ` +
            `Route upkeep would fall by ${round(sh.upkeep - alternative.cost)} gold/min. ` +
            `Fleet upkeep only falls if you retire a ship.`,
        });
      }
    }

    // --- IDEA: one hull could do the lot --------------------------------
    //
    // Still one hull per run — fewer things to keep track of is the whole
    // point of this board. What changed in build 136 is WHICH one it keeps.
    //
    // It used to keep the biggest hold, which is backwards: per cargo slot a
    // Schooner costs 7.5 gold and a Clipper 43.8, for the same influence per
    // slot either way. So "keep the Clipper, free the Schooner" saved 15 gold
    // a minute while spending 175 — it freed the cheap hull. Now it keeps the
    // CHEAPEST hull that can actually do the job, which is strictly better on
    // both counts: same single hull, less gold.
    //
    // "Can actually do the job" is two tests, not one. Slots: a cargo slot
    // holds one good, so it needs at least as many as the run has goods. And
    // tonnage, WHEN the run is timed — a cheap small hull that can't shift
    // what the run has to shift is not a saving, it's a blocked run.
    if (d.ships.length > 1 && !d.ships.some(s => ships[s.idx].returnCargo?.length)) {
      const all = new Set<string>();
      for (const sh of d.ships) for (const g of sh.goods) all.add(norm(g));
      const sized = !untimed.length && needed > EPS;
      const capable = d.ships.filter(
        (sh) =>
          sh.holds !== undefined &&
          all.size > 0 &&
          all.size <= sh.holds &&
          // Only hold it to the tonnage when the tonnage is actually known.
          (!sized || (sh.rt && slotsFor(sh.rt) <= sh.holds))
      );
      // Cheapest first; a hull with no upkeep figure can't be compared, so it
      // sorts last and never displaces one that can be. Ties fall back to the
      // old rule (bigger hold), then the name, so this stays deterministic.
      const keep = capable.sort(
        (a, b) =>
          (a.upkeep ?? Infinity) - (b.upkeep ?? Infinity) ||
          (b.holds || 0) - (a.holds || 0) ||
          a.name.localeCompare(b.name)
      )[0];
      if (keep) {
        const freed = d.ships.filter((sh) => sh.name !== keep.name);
        // Only claim a saving when every hull involved has a figure — a
        // number that quietly omits the untyped ship would be a lie.
        const known = keep.upkeep !== undefined && freed.every((sh) => sh.upkeep !== undefined);
        const saved = known
          ? freed.reduce((a, sh) => a + (sh.upkeep as number), 0)
          : 0;
        notes.push({
          kind: "merge",
          idea: true,
          text:
            `${keep.name}${keep.type ? ` (${keep.type})` : ""} alone covers all ${plural(
              all.size,
              "good"
            )} on this run — that frees ${list(freed.map((sh) => sh.name))}` +
            (saved > 0 ? `, saving ${round(saved)} gold a minute.` : "."),
        });
      }
    }

    out.push({ ...(directSale && {directSale}), from: d.from, to: d.to, goods, ships: d.ships, notes, needed, capacity, untimed });
  }

  // --- hulls doing nothing while a leg goes uncarried --------------------
  const uncarried = out.filter((l) => l.notes.some((n) => n.kind === "no-ship")).length;
  if (uncarried && idlers)
    loose.push({
      kind: "idle",
      text: `${plural(uncarried, "run has", "runs have")} nothing carrying ${
        uncarried === 1 ? "it" : "them"
      }, and ${plural(idlers, "ship is", "ships are")} sitting idle.`,
    });

  // Problems first — this board exists to be read top-down when you've lost
  // the thread — then ideas, then the runs that are simply fine.
  const rank = (l: RouteLeg) =>
    l.notes.some((n) => !n.idea) ? 0 : l.notes.length ? 1 : 2;
  out.sort(
    (a, b) => rank(a) - rank(b) || a.from.localeCompare(b.from) || a.to.localeCompare(b.to)
  );

  const all = [...out.flatMap((l) => l.notes), ...loose];
  return {
    legs: out,
    loose,
    issues: all.filter((n) => !n.idea).length,
    ideas: all.filter((n) => n.idea).length,
  };
}
