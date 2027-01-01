"use client";
import { updateTimedShip } from "./routeTiming";
import { salePorts } from "./traderStops";
import { parseGoodsPlans, type GoodsPlan } from "./goodsOverview";
import { parsePickups, syncPickupLinks, type PickupStop } from "./mapPickups";
import { detachSite, renameMappedIsland } from "./seedChart";
import { logPurchase, recordOrder, reviseOrder, undoFleet, type FleetOrder, type FleetTask } from "./fleetOrders";
import { configuredHub, destination } from "./distribution";
import { farmSeed, fitSeed, resizedProductivity, seedItem } from "./seeds";
// Auth + companion (Tracker) state. Only quests/islands/islandChecks have UI
// now — the retired Playbook/Session fields (openq, focus, shutdown,
// parkinglot, sessions) are still loaded/saved so old localStorage and sync
// blobs round-trip.
// Original localStorage values carry over. Synced tracker storage separates
// from the legacy app on first connection. Signed-in state syncs to the
// server: merge independent task edits and keep conflicting copies in History.
import { autoPopulation } from "./autoPopulation";
import { houseAddition } from "./houseAddition";
import { queueUnlock } from "./unlockChain";
import { recordPasses, rememberSupply, promotionOrder, readyPromotion, promotionStep } from "./taskPriority";
import { chainTasks, deferChain, moveRecipe, recipeGroup, recipeWaits } from "./taskChains";
import { parseTradeSample, type TradeSample } from "./tradeHistory";
import { mergeFleet } from "./a7sFleet";
import type { Snapshot } from "./a7s";
import { importedTasks, mergeIslands, type IslandMatch } from "./a7sMerge";
import { refreshAudit, verifyCount } from "./islandAudit";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { advancePopulation, chosenBuilding, upgradeChoice, CHECK_IN_NOTE, growthStep, growthLast, leftIsland, openEnd, pierChanged, unlockWhy, placedTasks, reachedGrowth, seedGrowth, syncGrowth, syncLeave } from "./progression";
import { applyEmpire, empireLocations, parseSites, type Location, type Site } from "./empireSetup";
import { planningRegion, regionalPlans, type RegionalPlan } from "./empire";
import { islandPaused, pausePatch, parseSetups, type IslandSetup } from "./islandSetup";
import { DEFAULT_BAND } from "./dataset";
import type { CalcState } from "./engine";
import { GAMES, gameKey, isGame, type Game } from "./games";
// Runtime import is safe: ledger.ts takes only TYPES from this file, so there
// is no import cycle once TypeScript erases them.
import { irrigationCapable, SILO_ON, teachRecipes, type IslandSupply, type PopSettings, type UserRecipe } from "./ledger";
import { deliveryTaskPlan } from "./deliveryTasks";
import { maintenanceNeeds, raisedTargetTasks, supplyOrders } from "./maintenanceNeeds";
import { BUILD_TASK_NOTE, buildSteps, settledLedgers, buildNeeds, buildTaskText, buildTaskPlan, SHIP_IN, catchUpPlan, islandIdOf, planBuildTasks, isAutoTask, keyTasks, skipTarget, staleBuildTasks, taskBuilding, taskIsle, type TaskPlan } from "./autotasks";
import { mergeTaskEdits } from "./taskMerge";
import { ORDER_KEY, TASK_KEY, byName, keyParts, orderKeys, taskKey } from "./taskKey";

export { GAMES, isGame, type Game } from "./games";

export const OQ_KEYS = [
  "furcoat",
  "steelworks_tier",
  "cf_fertilities",
  "cf_minerals",
  "cf_size",
  "mail_income",
  "tourism_income",
] as const;
export const FOCUS_KEYS = ["phase", "working_on", "unfinished", "next", "balance"] as const;
export const SHUTDOWN_COUNT = 6;

const ls = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

// M10: one app, two games. Each keeps its own quests/islands/inventory — a
// Rome playthrough and an 1800 one are separate worlds, not a shared list.
export const GAME_KEY = "anno_game";

// 1800 keeps the bare legacy key names so values saved by the old single-file
// app (and /legacy.html, which still reads them) carry over untouched; every
// other game gets the prefix its GAMES row declares (M12).
const gkey = gameKey;

// Saves (build 67): one Anno save game = one set of quests/islands/inventory.
// Each game keeps its own list of them. The FIRST save has the id "" and lives
// on the bare keys above — so everything saved before this feature simply
// becomes "Main", nothing moves, and /legacy.html still reads it. Extra saves
// hang off suffixed keys.
export interface SaveMeta {
  id: string;
  name: string;
}
export const DEFAULT_SAVE_NAME = "Main";
const savesKey = (game: Game) => gkey(game, "anno_saves");
const curSaveKey = (game: Game) => gkey(game, "anno_save");
function skey(game: Game, base: string, id: string): string {
  const k = gkey(game, base);
  // Only the original 1800 save ever used the standalone page's keys.
  if (!id && game === "anno1800" && ls.get("anno_tracker_split") === "1") return "tracker_" + k;
  return id ? `${k}__${id}` : k;
}
function newSaveId(): string {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** M14 stage 1: an island's permanent id. Like a save id it must be minted
 *  OUTSIDE a state updater (build 175) — StrictMode runs updaters twice. */
function newIslandId(): string {
  return `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
/** M14 stage 2: a task's permanent id — same rule. */
function newTaskId(): string {
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
export const TASK_ID = /^t[a-z0-9]{6,24}$/;
/** A COPIED save (duplicate, import) is a different playthrough: its islands
 *  and tasks must not share ids with the original — an id is one database
 *  row. They are dropped here and the provider's id effect mints new ones. */
function stripIds(d: CompanionData): CompanionData {
  const islandSetups = Object.fromEntries(
    Object.entries(d.islandSetups || {}).map(([n, s]) => {
      const { id: _id, ...rest } = s;
      return [n, rest];
    })
  );
  // A task's key names an island by id and its blockers are task ids — both
  // belong to the original. The key goes back to naming its island by NAME
  // (`keyTasks` gives it the copy's island id) and blockers go back to the
  // blocker's text (`linkBlockers` turns that into the copy's task id).
  const text = new Map((d.quests || []).flatMap((q) => (q.id ? [[q.id, q.t] as const] : [])));
  const isle = new Map(Object.entries(d.islandSetups || {}).flatMap(([n, s]) => (s.id ? [[s.id, n] as const] : [])));
  const quests = (d.quests || []).map((q) => {
    const { id: _id, k, wb, wq, ...rest } = q;
    const kp = keyParts(k);
    const out: QuestItem = kp && isle.has(kp.islandId) ? { ...rest, k: byName(kp.kind, isle.get(kp.islandId)!, kp.name) } : rest;
    const on = [...parseBlockers(wq), ...(wb || []).flatMap((b) => (text.has(b) ? [text.get(b)!] : []))];
    return on.length ? { ...out, wq: on } : out;
  });
  return { ...d, islandSetups, quests };
}

export interface Productivity {
  ashCovered?: number; // seeded farms also in Wood Ash range, zero opts out
  percent: number; // total % for manual entries, base + bonus for specialists
  covered: number;
  specialist?: string;
}

export interface CheckItem {
  productivity?: Productivity;
  t: string;
  done: boolean;
  n?: number; // count, for building items ("Sheep Farm ×2"); absent = 1
  // How many of the line's n farms have a silo module fitted (bolt-on, animal
  // farms only) — a line can be part-silo'd, e.g. 3 of 5. Absent = none.
  s?: number;
  irrigated?: number; // Number of Enbesa livestock farms with irrigated pastures.
  // How many of the line's n buildings are inside a power plant's radius
  // (Old World only) — same part-line idea as silos. Absent = none.
  e?: number;
  // Switched off (build 129): built, but paused in-game — the ledger skips the
  // whole line (no output, no inputs, no feed, no fuel) while the row stays in
  // the inventory and still counts as built for the plan check. Absent = running.
  off?: boolean;
}

// A calculator plan linked to an island (M4) — a snapshot taken at link time
// (from a saved plan or the live calculator), so it works offline and
// survives the saved plan being deleted. Re-link to pick up plan edits.
export interface IslandPlan {
  name: string;
  st: CalcState;
}

export interface QuestItem {
  fleet?: FleetOrder & { batch: string };
  t: string;
  done: boolean;
  passed?: number; // newer tasks completed while this one was ready
  deferredAt?: number; // manual move within equally urgent supply chains
  added: number; // epoch ms when tracked; 0 = unknown (pre-build-28 items)
  sess: number; // play-session counter value when tracked
  note?: string; // context line (storyline picker entries)
  // Blocked, not abandoned: you reached this task and couldn't do it yet (no
  // bricks, no ship, region not unlocked). Waiting quests sink below the open
  // list and out of the way, keeping the order you built. Absent = actionable.
  w?: boolean;
  wn?: string; // what it's waiting on, free text ("bricks")
  // …or on OTHER TASKS in the list (build 66; a list since build 70, because a
  // task usually needs several things first) — by their permanent ID since M14
  // stage 2b, so rewording a blocker touches nothing else. Ticking or deleting
  // a blocker drops it from here, and emptying the list frees the task.
  wb?: string[];
  // Blockers by their TEXT — how they were stored before stage 2b, and how a
  // copied save (whose tasks get new ids) carries them for a moment. Never
  // written by an edit: `linkBlockers` turns each into the id above as soon as
  // the task it names has one. A bare string from before build 70 parses as a
  // list of one.
  wq?: string[];
  // …or on the clock (build 68): epoch ms at which the wait is up. Some waits
  // are only time passing — a clipper crossing to the New World, a build
  // finishing — so park the task with a timer and it frees itself. Independent
  // of `wn`/`wq`: whichever comes first frees the task.
  wt?: number;
  // Why this task came back on its own — a timer rang, or its last blocker was
  // ticked off. Kept until you clear it (or tick the task off), because it
  // almost always happens while you're in the game rather than looking at this
  // list; without the mark the task would just be quietly sitting at the top
  // next time you glanced over. `true` from before build 70 means a timer.
  wr?: "timer" | "deps";
  /** M14 stage 2b: set on a task the APP wrote — kind | island id | building
   *  (taskKey.ts). The automatic queues find their task by this, not by its
   *  wording, so it can be reworded or recounted and still be found. */
  k?: string;
  /** M14 stage 2b: the task's place in the list as a sortable string. The
   *  array is still the order; `orderKeys` keeps this in step with it,
   *  changing as few keys as it can. */
  p?: string;
  /** M14 stage 2: the task's permanent id — the key of its database row.
   *  Given by the provider's id effect (tasks are written in many places,
   *  most of them inside state updaters, where an id must never be minted),
   *  so a task can be without one for a moment. Kept LAST in the object. */
  id?: string;
}

/** One ship in the fleet list. `name` is what you called it in game — the only
 *  handle you'd recognise. `doing` and `at` are both picked from menus (build
 *  76): what it's on, and where you left it. Stored as plain strings so an
 *  island rename or a new status doesn't need a migration; `at` holding a place
 *  that no longer exists just shows as it was.
 *
 *  `at` is the REGION it's in (build 79) — which ocean a ship is on is what you
 *  actually forget, and an exact island only matters where you can trade. Ships
 *  from before that hold an island name, which the menu keeps offering rather
 *  than dropping. A trade route is the exception, and gets its own three: the
 *  two islands it runs between and what it carries. */
export interface ShipItem {
  // The overflow stop belongs to this hull, since other runs on the same leg
  // may carry goods for a different trader. Reserves follow cargo slot order.
  collection?: { trader: string; minimums: number[]; returnTrader?: string; permanent?: string[]; pickups?: PickupStop[] };
  bought?: true;
  a7sId?: string;
  a7sRoute?: string;
  observed?: TradeSample;
  name: string;
  type?: string;
  doing?: string;
  at?: string;
  from?: string;
  to?: string;
  // What the route carries — a list, because one run usually hauls several
  // goods (build 80). Free text typed before that is split on commas so a
  // "Rum, Coffee" turns into two goods rather than one odd one.
  cargo?: string[];
  returnCargo?: string[];
  // What's socketed aboard (M11b) — item names from the ship-items pack.
  // Distinct from cargo: cargo is the hold, these are the crew slots. NOT
  // comma-split like cargo, because item names legitimately contain commas.
  items?: string[];
  // A hand-timed lap in minutes overrides the latest observed average.
  rt?: number;
  // Earlier deliveries on existing links share the same hold and lap.
  via?: string[];
  laps?: number[];
}

/** One good flowing between two islands (build 96): ticked on a surplus row
 *  in the source island's ledger. The two ledgers link up — the source shows
 *  the good as exported, the destination stops alarming on its deficit.
 *  `good` is the ledger row's display name; islands are their given names. */
export interface TradeLink {
  mapPickup?: true;
  a7sVia?: { carrier: string; title: string; observed?: TradeSample };
  good: string;
  from: string;
  to: string;
  /** Cap: at most this many t/min ride the link. Absent = uncapped (the link
   *  takes whatever is spare — every pre-cap link behaves as it always did);
   *  0 is a real cap, the way an island keeps its whole surplus home. */
  tpm?: number;
  /** Build 186: the source is asked to MAKE what the destination lacks. */
  make?: boolean;
}

function parseLinks(raw: unknown): TradeLink[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: TradeLink[] = [];
  for (const x of raw) {
    const o = x as { mapPickup?:unknown; good?: unknown; from?: unknown; to?: unknown; tpm?: unknown; make?: unknown; a7sVia?: { carrier?: unknown; title?: unknown; observed?: unknown } };
    const good = String(o?.good ?? "").trim();
    const from = String(o?.from ?? "").trim();
    const to = String(o?.to ?? "").trim();
    if (!good || !from || !to || from.toLowerCase() === to.toLowerCase()) continue;
    const key = `${good}|${from}|${to}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const cap = Number(o?.tpm);
    const observed = parseTradeSample(o?.a7sVia?.observed);
    out.push({
      good,
      from,
      to,
      // A junk cap (negative, NaN, from an old blob) parses as uncapped.
      ...(o?.tpm != null && Number.isFinite(cap) && cap >= 0 ? { tpm: cap } : {}),
      ...(typeof o?.a7sVia?.carrier === "string" && typeof o.a7sVia.title === "string"
        ? { a7sVia: { carrier: o.a7sVia.carrier, title: o.a7sVia.title, ...(observed ? { observed } : {}) } } : {}),
      ...(o?.mapPickup===true ? {mapPickup:true as const}:{}),
      ...(o?.make === true ? { make: true } : {}),
    });
  }
  return out;
}

/** A route's goods. Takes the list it writes now, or the one free-text string
 *  it wrote before — "Rum, Coffee & Sugar" becomes three goods. */
function parseCargo(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,;+&]|\band\b/i)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of list) {
    const s = typeof x === "string" ? x.trim() : "";
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
  }
  return out;
}

/** Taught recipes (M13) out of untrusted data. A row must have a building, a
 *  good and a positive cycle time; junk amounts fall back to the 1-ton
 *  default, junk inputs are dropped. Deduped by building name — the entry the
 *  inventory matches on — first row wins, like the ledger's `register`. */
function parseRecipes(raw: unknown): UserRecipe[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: UserRecipe[] = [];
  for (const x of raw) {
    const o = x as { building?: unknown; good?: unknown; time?: unknown; amount?: unknown; inputs?: unknown };
    const building = String(o?.building ?? "").trim();
    const good = String(o?.good ?? "").trim();
    const time = Number(o?.time);
    const k = building.toLowerCase();
    if (!building || !good || !Number.isFinite(time) || time <= 0 || seen.has(k)) continue;
    seen.add(k);
    const rec: UserRecipe = { building, good, time };
    const amount = Number(o?.amount);
    if (Number.isFinite(amount) && amount > 0 && amount !== 1) rec.amount = amount;
    if (Array.isArray(o?.inputs)) {
      const inputs = (o.inputs as unknown[]).map((i) => String(i).trim()).filter(Boolean);
      if (inputs.length) rec.inputs = inputs;
    }
    out.push(rec);
  }
  return out;
}

// The manifest, route editor and older saves identify a vessel by name.
// Give an unnamed hull a unique, editable label in the same field.
export function shipLabels(ships: ShipItem[]) {
  const used = new Set(ships.map(s => s.name.trim().toLowerCase()));
  const next = new Map<string, number>();
  return (type: string) => {
    const hull = type.trim(), key = hull.toLowerCase();
    if (!hull) return "";
    let i = next.get(key) ?? 1;
    while (used.has(key + " #" + i)) i++;
    next.set(key, i + 1);
    return hull + " #" + i;
  };
}

export function nextShipLabel(ships: ShipItem[], type: string) {
  return shipLabels(ships)(type);
}

function parseShips(raw: unknown): ShipItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => {
      const o = x as {
        name?: unknown;
        type?: unknown;
        doing?: unknown;
        at?: unknown;
        from?: unknown;
        to?: unknown;
        cargo?: unknown;
        collection?: ShipItem["collection"];
        returnCargo?: unknown;
        bought?: unknown;
        items?: unknown;
        rt?: unknown;
        via?: unknown;
        laps?: unknown;
        a7sId?: unknown;
        a7sRoute?: unknown;
        observed?: unknown;
      };
      const name = String(o?.name ?? "").trim();
      const type = String(o?.type ?? "").trim();
      const doing = String(o?.doing ?? "").trim();
      const at = String(o?.at ?? "").trim();
      const from = String(o?.from ?? "").trim();
      const to = String(o?.to ?? "").trim();
      const cargo = parseCargo(o?.cargo);
      const returnCargo = parseCargo(o?.returnCargo);
      const c = o?.collection;
      const pickups=parsePickups(c?.pickups,from,to,cargo);
      const permanent=parseCargo(c?.permanent);
      const collection = c && from && to && cargo.length && doing==="Trade route" &&
        ((pickups && (c.trader==="" || salePorts.some(p=>p.name===c.trader))) || salePorts.some(p=>p.name===c.trader && p.region==="ow")) &&
        Array.isArray(c.minimums) && c.minimums.length===cargo.length &&
        c.minimums.every(n=>Number.isSafeInteger(n) && n>=0)
        ? {trader:c.trader,minimums:c.minimums,...(pickups && {pickups}),...(returnCargo.length && !pickups && salePorts.some(p=>p.region==="ow" && p.name===c.returnTrader) && {returnTrader:c.returnTrader,
          ...(permanent.length && permanent.filter(g=>!returnCargo.includes(g)).length<=2 && {permanent})})} : undefined;
      // Socketed items (M11b): trim + dedupe only — no comma splitting, since
      // item names contain commas ("Dario, the Vintner" would shear in two).
      const items = parseBlockers(o?.items);
      // A lap time is minutes and must be a real positive number — anything
      // else (a blank box, a stray string, an infinity) is "never timed".
      const observed = parseTradeSample(o?.observed);
      const via = Array.isArray(o?.via) && cargo.length===1 ? [...new Set(o.via.filter((v):v is string=>
        typeof v==="string" && !!v.trim() && v!==from && v!==to))] : [];
      const laps = Array.isArray(o?.laps) ? o.laps.filter(v=>Number.isFinite(v) && v>0).slice(-5) : [];
      const rtRaw = Number(o?.rt);
      const rt = Number.isFinite(rtRaw) && rtRaw > 0 ? rtRaw : 0;
      return {
        name,
        ...(type ? { type } : {}),
        ...(o?.bought === true && { bought: true as const }),
        ...(doing ? { doing } : {}),
        ...(at ? { at } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(cargo.length ? { cargo } : {}),
        ...(collection && {collection}),
        ...(returnCargo.length && from && to && cargo.length ? { returnCargo } : {}),
        ...(items.length ? { items } : {}),
        ...(rt ? { rt } : {}),
        ...(rt && laps.length ? { laps } : {}),
        ...(via.length ? { via } : {}),
        ...(observed ? { observed } : {}),
        ...(typeof o?.a7sId === "string" && /^\d{1,20}$/.test(o.a7sId) ? { a7sId: o.a7sId } : {}),
        ...(typeof o?.a7sRoute === "string" && o.a7sRoute ? { a7sRoute: o.a7sRoute } : {}),
      };
    })
    .filter((s) => s.name);
}

/** ledger.ts's PopSettings with every knob concrete, so the UI always has a
 *  definite value to show. */
export type PopCfg = Required<Omit<PopSettings,"romePacks">> & { romePacks?: number; supply?: Record<string, IslandSupply> };

export const DEFAULT_POP_CFG: PopCfg = { cons: 100, lifestyle: false, band: DEFAULT_BAND };

export interface CompanionData {
  openq: Record<string, string>;
  focus: Record<string, string>;
  shutdown: boolean[];
  parkinglot: string[];
  quests: QuestItem[];
  // Play sessions completed so far; a session "ends" when the Shutdown Check
  // is fully ticked. Quest age = sessions - quest.sess.
  sessions: number;
  // The player's island names, for tagging quests with a location.
  islands: string[];
  // Per-island inventory checklists, keyed by island name.
  islandChecks: Record<string, CheckItem[]>;
  // Linked calculator-plan snapshots, keyed by island name (M4).
  islandPlans: Record<string, IslandPlan>;
  // Which world each island is in ("ow"|"nw"|"ar"|"en"), keyed by island
  // name; absent = unknown (pre-build-47 islands) → no datalist filtering.
  islandRegions: Record<string, string>;
  // What is displayed in this island's culture buildings (M11), keyed island →
  // building id ("zoo"|"museum"|"garden") → the item names placed there. Per
  // island because a set only pays out when it is complete in ONE building.
  islandCulture: Record<string, Record<string, string[]>>;
  // Who is socketed in this island's Trade Union / Town Hall / Harbourmaster's
  // Office / Arctic Lodge (M11b), keyed island → socket id ("tu"|"th"|"hm"|
  // "al") → item names. One pooled list per socket TYPE per island, not per
  // building instance — same call as culture's one-zoo list: naming "Trade
  // Union #3" is ceremony the recall question doesn't need. Ship items live on
  // the ship (ShipItem.items), because ships move.
  islandItems: Record<string, Record<string, string[]>>;
  // Who lives on each island (M8), keyed island → tier id → headcount. Feeds
  // resident consumption into the island ledger: net = makes − chain − eaten.
  islandPop: Record<string, Record<string, number>>;
  // Goods this island buys in from off the map (build 132) — a Docklands
  // contract, or anything else arriving from outside the player's own
  // islands. Keyed island → good names. The ledger keeps the row but stops
  // pricing a fix for it, so a good on contract stops reading as short.
  islandTrade: Record<string, string[]>;
  islandSetups: Record<string, IslandSetup>;
  // Survey targets must not trigger a recalculation of housing occupancy.
  plannedSites?: Site[];
  resourceTargets?: Record<string, number>;
  goodsPlans?: Record<string, GoodsPlan>;
  workforceBonus?: number;
  // The consumption knobs residents are fed at (M8) — ONE setting per save,
  // like the calculator's: 1800's lifestyle toggle + consumption %, 117's
  // needs band. Fields the game doesn't use just sit unread.
  popCfg: PopCfg;
  // The fleet (build 75). Ships move between islands, so they're a list of
  // their own rather than island inventory: what it's called, what it is, and
  // what it's doing right now.
  ships: ShipItem[];
  // Goods flowing island → island (build 96), ticked on the ledger's surplus
  // rows. Complements the ships' routes, which imply the same thing when
  // from/to/cargo are filled in.
  islandLinks: TradeLink[];
  // Production facts typed in as the player learns them from the game (M13) —
  // only read by the four packless games, where they ARE the ledger's index
  // (`teachRecipes`). Per save like everything else here: a purist would call
  // rates a game fact, but riding CompanionData bought storage, sync, backup
  // and import for free, and one playthrough per game is the actual shape of
  // play. Games with a pack never read these.
  userRecipes: UserRecipe[];
}

// findIndex, but "no match" means "the end" — the insertion point that keeps
// the quest array partitioned open → waiting → done.
function firstIndexOf(quests: QuestItem[], pred: (q: QuestItem) => boolean): number {
  const f = quests.findIndex(pred);
  return f < 0 ? quests.length : f;
}

// A snapshot can jump many milestones. Price the current gaps once across
// the whole trade network, without replaying historical unlocks. Keep IDs,
// waiting tasks and blockers when the same work is still needed.
function guideImport(d: CompanionData, game: Game, matches: IslandMatch[]) {
  const all = buildNeeds(d, game);
  const names = matches.map(m => m.target);
  // An emptied island also needs its obsolete build tasks withdrawn.
  const scope = Object.fromEntries(names.map(n => [n, all[n] ?? {}]));
  const plan = staleBuildTasks(d, game, scope);
  plan.add = planBuildTasks(d.quests, {}, scope, true, islandIdOf(d)).add;
  let next = applyTaskPlan(d, plan);
  for (const name of names) {
    if (next.islandSetups[name]?.role === "industry") {
      next = syncLeave(next, game, name, true);
    } else if (!next.islandSetups[name]?.hidePop) {
      next = { ...next, quests: syncGrowth(next.quests, next, game, name, true) };
    }
  }
  return next;
}


const qkey = (t: string) => t.trim().toLowerCase();

/** Keep new shortages in supplier-first order. Imports and manual catch-up
 *  still append to the open list. Existing rows retain their positions. */
function applyTaskPlan(d: CompanionData, plan: TaskPlan, frontGame?: Game): CompanionData {
  const steps = frontGame === "anno1800" && plan.add.length ? buildSteps(d, frontGame) : undefined;
  const priority = (q: Pick<QuestItem, "t" | "k" | "note">) => {
    if (!steps || q.note !== BUILD_TASK_NOTE) return undefined;
    const island = taskIsle(d, q);
    const building = taskBuilding(q.t);
    return island && building ? steps[island]?.[building]?.priority : undefined;
  };
  let front = 0;
  let quests = d.quests.slice();
  // The plan names tasks by the task itself. One that an earlier step of this
  // same plan replaced (a waiter that was just freed) is found by its id.
  const at = (q: QuestItem) => {
    const i = quests.indexOf(q);
    return i >= 0 || !q.id ? i : quests.findIndex((x) => x.id === q.id);
  };
  for (const r of plan.retext) {
    const i = at(r.q);
    if (i < 0 || quests[i].done) continue;
    if (quests.some((x, j) => j !== i && !x.done && qkey(x.t) === qkey(r.to))) continue;
    quests[i] = { ...quests[i], t: r.to };
  }
  for (const t of plan.done) {
    const i = at(t);
    if (i < 0 || quests[i].done) continue;
    const [q] = quests.splice(i, 1);
    const next: QuestItem = { ...q, done: true };
    delete next.w;
    delete next.wn;
    delete next.wb;
    delete next.wq;
    delete next.wt;
    delete next.wr;
    quests.push(next);
    quests = freeBlockedBy(quests, q);
  }
  for (const t of plan.drop) {
    const i = at(t);
    if (i < 0 || quests[i].done || quests[i].note !== BUILD_TASK_NOTE) continue;
    const [q] = quests.splice(i, 1);
    quests = freeBlockedBy(quests, q);
  }
  for (const a of plan.add) {
    if (quests.some((x) => !x.done && ((!!a.k && x.k === a.k) || qkey(x.t) === qkey(a.t)))) continue;
    // A building chosen before its inputs were needed now has a quantity.
    // Keep the original position, task id and any waiting relationships.
    const building = a.note === BUILD_TASK_NOTE && taskBuilding(a.t);
    if (building) {
      const island = taskIsle(d, a);
      const i = quests.findIndex(q => !q.done && chosenBuilding(q) === building && taskIsle(d, q) === island);
      if (i >= 0) {
        quests[i] = { ...quests[i], t: a.t, note: a.note, k: a.k };
        continue;
      }
    }
    // Insert only new work. Preserve player order, including the order of
    // existing chains, and keep new suppliers ahead of their factories.
    const rank = priority(a);
    if (rank === 1 || rank === 2) {
      for (let j = front; j < quests.length; j++) {
        const q = quests[j];
        if (q.done || q.w) continue;
        if ((priority(q) ?? Infinity) < rank) front = j + 1;
        if (promotionStep(q)) {
          const island = taskIsle(d, q);
          if (island && island === taskIsle(d, a) && readyPromotion(d, q, island, settledLedgers(d, "anno1800")[island] || []))
            front = j + 1;
        }
      }
    }
    quests.splice(frontGame ? front++ : openEnd(quests), 0, {
      t: a.t,
      done: false,
      added: Date.now(),
      sess: d.sessions || 0,
      note: a.note,
      ...(a.k ? { k: a.k } : {}),
    });
  }
  return { ...d, quests };
}

/** Shared by the construction checklist and completed build tasks. */
function recordConstruction(d: CompanionData, island: string, building: string, count: number, newSilos = 0): CompanionData {
  const lines = [...(d.islandChecks[island] || [])];
  const i = lines.findIndex(c => c.t.trim().toLowerCase() === building.toLowerCase());
  const line = lines[i] ?? { t: building, done: false };
  const n = Math.max(1, count);
  lines[i < 0 ? lines.length : i] = {
    ...line, done: count > 0, n,
    ...(line.irrigated ? { irrigated: Math.min(n,line.irrigated) } : {}),
    s: Math.min(n, (line.done ? line.s || 0 : 0) + newSilos), e: Math.min(n, line.e || 0),
    productivity: resizedProductivity(line, n, d.islandItems?.[island]?.tu),
  };
  return { ...d, islandChecks: { ...d.islandChecks, [island]: lines } };
}

// Only a generated task that still matches a live requirement can add stock.
// Never infer construction from a free-text task, a stale completion or sync.
// Build 198: `built` is how many you actually put up, when the row's counter
// was moved — a chain often means two where the task asked for one. Without it
// a build task records its own count, and an unlock task ("Build Brick
// Factory") records one unless that building already stands there.
/** Build 205: unticking a "ship in X" task takes back the "bought in" mark
 *  the tick made — so a wrong press of Buy from trader is undone where it
 *  was made, and the row's two answers come back. Only the app's own task. */
function unbuy(d: CompanionData, q: QuestItem): CompanionData {
  const b = taskBuilding(q.t);
  const island = taskIsle(d, q);
  if (!b || !island || !b.startsWith(SHIP_IN) || q.note !== BUILD_TASK_NOTE) return d;
  const good = b.slice(SHIP_IN.length).toLowerCase();
  const cur = d.islandTrade?.[island] || [];
  const next = cur.filter((g) => g.toLowerCase() !== good);
  if (next.length === cur.length) return d;
  const islandTrade = { ...(d.islandTrade || {}) };
  if (next.length) islandTrade[island] = next;
  else delete islandTrade[island];
  return { ...d, islandTrade };
}

// Only generated construction tasks promise an inventory change. Unlock
// reminders may refer to a building already recorded by another action.
function recordedBuild(before: CompanionData, after: CompanionData, task: QuestItem, built?: number) {
  const supply = task.note === BUILD_TASK_NOTE;
  const name = supply ? taskBuilding(task.t) : unlockWhy(task) ? /: Build (.+)$/.exec(task.t.trim())?.[1] : null;
  if (!name || name.startsWith(SHIP_IN)) return true;
  const island = taskIsle(before, task);
  if (!island) return false;
  const silo = name.startsWith(SILO_ON);
  const building = qkey(silo ? name.slice(SILO_ON.length) : name);
  const count = (d: CompanionData) => (d.islandChecks[island] ?? []).reduce((sum,c) =>
    sum + (c.done && qkey(c.t) === building ? (silo ? c.s || 0 : c.n || 1) : 0), 0);
  const prior = count(before);
  if (!supply && prior && built === undefined) return true;
  const asked = Number(/build (\d+)× /i.exec(task.t)?.[1] ?? 1);
  return count(after) - prior === (built ?? asked);
}

function completeConstruction(d: CompanionData, task: QuestItem, game: Game, built?: number): CompanionData {
  if (task.done) return d;
  if (task.note !== BUILD_TASK_NOTE) {
    const name = unlockWhy(task) ? /: Build (.+)$/.exec(task.t.trim())?.[1] : undefined;
    const island = taskIsle(d, task);
    if (!name || !island) return d;
    const line = (d.islandChecks[island] || []).find(c => qkey(c.t) === qkey(name));
    if (line?.done && built === undefined) return d;
    return recordConstruction(d, island, name, (line?.done ? line.n || 1 : 0) + Math.max(1, built ?? 1));
  }
  for (const [island, needs] of Object.entries(buildNeeds(d, game, true))) {
    for (const [building, asked] of Object.entries(needs)) {
      // The app's own task for this island + building: by its key, or — one
      // from before keys — by saying exactly what is still asked for.
      if (task.k
        ? task.k !== taskKey("build", d.islandSetups?.[island]?.id, building)
        : qkey(buildTaskText(island, building, asked)) !== qkey(task.t)) continue;
      // Build 182: ticking "ship in Rum" says it is arriving — the good is
      // marked bought in, never a building called "Ship in Rum".
      if (building.startsWith(SHIP_IN)) {
        const good = building.slice(SHIP_IN.length);
        const cur = d.islandTrade?.[island] || [];
        return cur.some((x) => qkey(x) === qkey(good)) ? d
          : { ...d, islandTrade: { ...(d.islandTrade || {}), [island]: [...cur, good] } };
      }
      const lines = d.islandChecks[island] || [];
      // Build 176: "build 1× Silo on Pig Farm" bolts silos onto farms you
      // already have — first line with room first — never a new building.
      if (building.startsWith(SILO_ON)) {
        let left = asked;
        const farm = qkey(building.slice(SILO_ON.length));
        const next = lines.map(c => {
          if (!left || !c.done || c.off || qkey(c.t) !== farm) return c;
          const add = Math.min(left, (c.n || 1) - Math.min(c.s || 0, c.n || 1));
          left -= add;
          return add ? { ...c, s: (c.s || 0) + add } : c;
        });
        return { ...d, islandChecks: { ...d.islandChecks, [island]: next } };
      }
      const line = lines.find(c => qkey(c.t) === qkey(building));
      const count = Math.max(1, built ?? asked);
      const newSilos = Math.min(count, buildSteps(d, game)[island]?.[building]?.newSilos || 0);
      // A paused group stays paused. New running buildings get their own line.
      if (line?.done && line.off) {
        const added = { t: building, n: count, done: true, s: newSilos };
        return { ...d, islandChecks: { ...d.islandChecks, [island]: [added, ...lines] } };
      }
      return recordConstruction(d, island, building, (line?.done ? line.n || 1 : 0) + count, newSilos);
    }
  }
  return d;
}

/** M14 stage 2b — the three things every task list is kept to, after any
 *  edit and for every save on load: the app's own tasks carry their key,
 *  blockers named by text are linked by id, and the order keys sort the way
 *  the list does. Pure; the SAME object when there is nothing to do. */
function tidyTasks(d: CompanionData, was?: CompanionData): CompanionData {
  const keyed = keyTasks(d);
  if (!keyed.quests) return keyed;
  const quests = fieldOrder(orderKeys(retireGeneratedChecks(linkBlockers(keyed.quests)), was?.quests));
  return quests === keyed.quests ? keyed : { ...keyed, quests };
}

/** A task's fields in the one order a loaded task has them (`parseQuests`),
 *  whichever edits added them — so the same list is the same bytes on every
 *  device, and a save that comes back from a file compares equal. */
const QUEST_FIELDS = ["t", "fleet", "done", "added", "passed", "deferredAt", "sess", "note", "w", "wn", "wb", "wq", "wt", "wr", "k", "p", "id"];
function fieldOrder(quests: QuestItem[]): QuestItem[] {
  let hit = false;
  const out = quests.map((q) => {
    let last = -1;
    let ok = true;
    for (const key of Object.keys(q)) {
      const i = QUEST_FIELDS.indexOf(key);
      if (i < 0) continue;
      if (i < last) ok = false;
      last = Math.max(last, i);
    }
    if (ok) return q;
    hit = true;
    const src = q as unknown as Record<string, unknown>;
    return Object.fromEntries(
      [...QUEST_FIELDS, ...Object.keys(q).filter((k) => !QUEST_FIELDS.includes(k))]
        .filter((k) => k in src)
        .map((k) => [k, src[k]])
    ) as unknown as QuestItem;
  });
  return hit ? out : quests;
}

// Old saves wrote lifestyle:false even if no player preference was ever set.
// Island choices (including an empty list) are explicit. Give only inhabited
// islands without a choice the unlocked lifestyle needs, before pricing tasks.
function residentDefaults(d: CompanionData, game: Game): CompanionData {
  if (game !== "anno1800" || d.popCfg.lifestyle) return d;
  let supply: Record<string, IslandSupply> | undefined;
  for (const [name, tiers] of Object.entries(d.islandPop)) {
    if (d.popCfg.supply?.[name] || !Object.values(tiers).some(n=>n>0)) continue;
    supply ??= { ...d.popCfg.supply };
    supply[name] = { basic:true, wants:"all", lifestyle:"all" };
  }
  return supply ? { ...d, popCfg:{ ...d.popCfg, supply } } : d;
}

function withBuildTasks(prev: CompanionData, next: CompanionData, game: Game): CompanionData {
  if (prev === next) return next;
  next = residentDefaults(next, game);
  let plan = buildTaskPlan(prev, next, game);
  if (next.islandChecks !== prev.islandChecks) {
    for (const q of next.quests) {
      const name = !q.done && chosenBuilding(q);
      if (!name) continue;
      const island = taskIsle(next, q);
      if (!island || next.islandChecks[island] === prev.islandChecks[island]) continue;
      const built = (c: { t: string; done: boolean }) => c.done && qkey(c.t) === qkey(name);
      if (next.islandChecks[island]?.some(built) && !prev.islandChecks[island]?.some(built)) {
        plan ??= { add: [], retext: [], done: [], drop: [] };
        plan.done.push(q);
      }
    }
  }
  let result = plan ? applyTaskPlan(next, plan, game) : next;
  for (const island of next.islands) {
    const setup = next.islandSetups?.[island];
    const was = prev.islandSetups?.[island]?.purpose;
    if (!setup?.purpose && !was) continue;
    const changed = JSON.stringify(setup?.purpose) !== JSON.stringify(was);
    if (!changed && (!setup?.purpose?.output ||
        growthStep(prev, game, island)?.t === growthStep(next, game, island)?.t)) continue;
    if (game === "anno1800" && was?.through !== setup?.purpose?.through) {
      const add = raisedTargetTasks(prev, result, island);
      if (add.length) result = applyTaskPlan(result, { add, retext: [], done: [], drop: [] }, game);
    }
    result = { ...result, quests: syncGrowth(result.quests, result, game, island, !setup?.hidePop) };
  }
  return result;
}

/** Blocker texts out of stored data: an array, or the pre-build-70 single
 *  string. Trimmed, de-duplicated, empties dropped. */
function parseBlockers(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of list) {
    const s = typeof x === "string" ? x.trim() : "";
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
  }
  return out;
}

/** The ids of the tasks this one waits on. */
export function blockersOf(q: QuestItem): string[] {
  return [...new Set((q.wb || []).filter((b) => typeof b === "string" && TASK_ID.test(b)))];
}
/** Blockers still named by their text — see QuestItem.wq. */
const pendingBlockers = (q: QuestItem): string[] => parseBlockers(q.wq);

/** `q` waiting on exactly these — the fields dropped when a list is empty. */
function withBlockers(q: QuestItem, ids: string[], texts: string[] = []): QuestItem {
  const { id, ...n } = q;
  delete n.wb;
  delete n.wq;
  if (ids.length) n.wb = ids;
  if (texts.length) n.wq = texts;
  return { ...n, ...(id ? { id } : {}) };
}

/** Blockers named by text become blockers by id, for every one whose task
 *  has an id (the first not-done task with that text is the one meant — the
 *  rule the text links always had). Pure; the same array when nothing moved.
 *  One whose task has no id yet waits for the id effect; one that names no
 *  open task is left for `healBlockers`. */
export function linkBlockers(quests: QuestItem[]): QuestItem[] {
  if (!quests.some((q) => q.wq?.length)) return quests;
  const byText = new Map<string, QuestItem>();
  for (const q of quests) if (!q.done && !byText.has(qkey(q.t))) byText.set(qkey(q.t), q);
  let hit = false;
  const out = quests.map((q) => {
    const texts = pendingBlockers(q);
    if (!texts.length) return q;
    const ids = blockersOf(q);
    const left: string[] = [];
    for (const t of texts) {
      const b = byText.get(qkey(t));
      if (b && b !== q && b.id) {
        if (!ids.includes(b.id) && b.id !== q.id) ids.push(b.id);
      } else left.push(t);
    }
    if (left.length === texts.length) return q;
    hit = true;
    return withBlockers(q, ids, left);
  });
  return hit ? out : quests;
}

/** The texts of the tasks that could be put in front of this one: every open
 *  task except itself, anything it already waits on, and anything that waits
 *  on IT — even through several others — so a loop can't be made. */
export function availableBlockers(quests: QuestItem[], i: number): string[] {
  const current = quests[i];
  if (!current || current.done) return [];
  // blocker → the tasks waiting on it. A task without an id yet stands in
  // under its text.
  const handle = (q: QuestItem) => q.id || "text:" + qkey(q.t);
  const byText = new Map<string, QuestItem>();
  for (const q of quests) if (!q.done && !byText.has(qkey(q.t))) byText.set(qkey(q.t), q);
  const on = (q: QuestItem) => [
    ...blockersOf(q),
    ...pendingBlockers(q).map((t) => (byText.has(qkey(t)) ? handle(byText.get(qkey(t))!) : "text:" + qkey(t))),
  ];
  const dependents = new Map<string, string[]>();
  for (const q of quests) {
    if (q.done) continue;
    for (const b of on(q)) {
      if (!dependents.has(b)) dependents.set(b, []);
      dependents.get(b)!.push(handle(q));
    }
  }
  const excluded = new Set([handle(current)]);
  for (const key of excluded)
    for (const child of dependents.get(key) || []) excluded.add(child);
  for (const b of on(current)) excluded.add(b);
  const seen = new Set<string>();
  return quests.flatMap(q => {
    const key = qkey(q.t);
    if (q.done || excluded.has(handle(q)) || seen.has(key)) return [];
    seen.add(key);
    return [q.t];
  });
}

// Everything a freed task drops on its way back to the open list: it is out of
// the waiting block now, and these fields only mean anything in there.
function clearWait(q: QuestItem, why: "timer" | "deps"): QuestItem {
  const n = { ...q, wr: why };
  delete n.deferredAt;
  delete n.w;
  delete n.wt;
  delete n.wb;
  delete n.wq;
  delete n.wn;
  return n;
}

// Remove only recognizable, unfinished auto-checks from older saves.
// Bypass each removed row so dependent tasks still wait on actual work.
function retireGeneratedChecks(quests: QuestItem[]): QuestItem[] {
  const retired = quests.filter(q => {
    if (q.done || !q.id) return false;
    if (q.note === CHECK_IN_NOTE) return q.t.endsWith(": check back in");
    if (!q.note?.startsWith("Unlock preparation · ")) return false;
    return /: (verify .+ delivery to .+|check staffing for .+|check access to .+|confirm .+|provide \d+ houses in total for .+)$/.test(q.t);
  });
  if (!retired.length || quests.some(q => !q.id)) return quests;
  const byId = new Map(retired.map(q => [q.id!, q]));
  const freed: QuestItem[] = [], rest: QuestItem[] = [];
  for (const q of quests) {
    if (byId.has(q.id!)) continue;
    if (!q.w || !q.wb?.some(id => byId.has(id))) {
      rest.push(q);
      continue;
    }
    const seen = new Set(q.wb);
    const texts = new Set(pendingBlockers(q));
    for (const id of seen) {
      const check = byId.get(id);
      if (!check) continue;
      for (const parent of blockersOf(check)) seen.add(parent);
      for (const text of pendingBlockers(check)) texts.add(text);
    }
    const ids = [...seen].filter(id => !byId.has(id) && id !== q.id);
    if (ids.length || texts.size || q.wt || q.wn) rest.push(withBlockers(q, ids, [...texts]));
    else freed.push(clearWait(q, "deps"));
  }
  return [...freed, ...rest];
}

// Drop `gone` from every waiting quest (build 66) — called when that task is
// ticked off or deleted. A quest with other blockers left keeps waiting; one
// that just lost its LAST is free, and goes to the top of the open list with
// the ⛓ mark, exactly as a rung timer does (build 70). What has just come free
// is what to go and do. Matched by id; a blocker still named by text (see
// QuestItem.wq) by that text.
function freeBlockedBy(quests: QuestItem[], gone: Pick<QuestItem, "id" | "t">): QuestItem[] {
  const key = qkey(gone.t);
  const freed: QuestItem[] = [];
  const rest: QuestItem[] = [];
  let touched = false;
  for (const q of quests) {
    const ids = blockersOf(q);
    const texts = pendingBlockers(q);
    const hit = (!!gone.id && ids.includes(gone.id)) || (!!key && texts.some((b) => qkey(b) === key));
    if (q.done || !q.w || !hit) {
      rest.push(q);
      continue;
    }
    touched = true;
    const leftIds = ids.filter((b) => b !== gone.id);
    const leftTexts = texts.filter((b) => qkey(b) !== key);
    if (leftIds.length + leftTexts.length) rest.push(withBlockers(q, leftIds, leftTexts));
    else freed.push(clearWait(q, "deps"));
  }
  if (!touched) return quests;
  return [...freed, ...rest];
}

// Free every waiting task whose timer has run out (build 68). Same landing spot
// as a blocker being ticked — the top of the open list — plus the ⏰ mark, since
// nobody is watching the page when it happens. Returns the array unchanged when
// nothing is due, so the tick can call it every second without dirtying state.
function ringTimers(quests: QuestItem[], now: number = Date.now()): QuestItem[] {
  const due = (q: QuestItem) => !q.done && !!q.w && !!q.wt && q.wt <= now;
  if (!quests.some(due)) return quests;
  const rung: QuestItem[] = [];
  const rest: QuestItem[] = [];
  for (const q of quests) {
    if (!due(q)) {
      rest.push(q);
      continue;
    }
    // Whatever else it was waiting on goes with the timer — whichever comes
    // first frees the task.
    rung.push(clearWait(q, "timer"));
  }
  return [...rung, ...rest];
}

// Blockers that are no longer open — ticked or deleted on another device, or
// dropped by /legacy.html, which doesn't know these fields — are gone as far as
// this task is concerned. Drop them on the way in, and free the task if that
// empties the list, rather than stranding it in the waiting block forever. It
// arrives marked, since the blocker was finished somewhere you couldn't see.
function healBlockers(quests: QuestItem[]): QuestItem[] {
  const open = new Set(quests.filter((q) => !q.done).map((q) => qkey(q.t)));
  const openIds = new Set(quests.flatMap((q) => (!q.done && q.id ? [q.id] : [])));
  const freed: QuestItem[] = [];
  const rest: QuestItem[] = [];
  let touched = false;
  for (const q of quests) {
    const ids = blockersOf(q);
    const texts = pendingBlockers(q);
    if (!q.w || !(ids.length + texts.length)) {
      rest.push(q);
      continue;
    }
    const leftIds = ids.filter((b) => openIds.has(b) && b !== q.id);
    const leftTexts = texts.filter((b) => open.has(qkey(b)));
    if (leftIds.length === ids.length && leftTexts.length === texts.length) {
      rest.push(q);
      continue;
    }
    touched = true;
    if (leftIds.length + leftTexts.length) rest.push(withBlockers(q, leftIds, leftTexts));
    else freed.push(clearWait(q, "deps"));
  }
  return touched ? [...freed, ...rest] : quests;
}

function parseChecks(raw: unknown): CheckItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => {
      const o = x as { t?: unknown; done?: unknown; n?: unknown; s?: unknown; e?: unknown; irrigated?: unknown; off?: unknown; productivity?: Productivity };
      const n = Math.max(1, Math.floor(Number(o?.n)) || 1);
      const mod = o?.productivity;
      const productivity = mod && Number.isFinite(mod.percent) && mod.percent > 0 &&
        Number.isInteger(mod.covered) && mod.covered > 0 ? {
          percent: mod.percent, covered: Math.min(n, mod.covered),
          ...(Number.isInteger(mod.ashCovered) && mod.ashCovered! >= 0 ? { ashCovered: mod.ashCovered } : {}),
          ...(typeof mod.specialist === "string" && mod.specialist ? { specialist: mod.specialist } : {}),
        } : undefined;
      // Electrified count (build 52) — no older form to migrate.
      const e = Math.min(n, Math.max(0, Math.floor(Number(o?.e)) || 0));
      let t = String(o?.t ?? "");
      // Silo count; build-39 data stored a boolean (all-or-nothing) — true
      // meant every farm in the line.
      let s = o?.s === true ? n : Math.max(0, Math.floor(Number(o?.s)) || 0);
      // Migrate pre-build-39 "(silo)" name variants to the silo count:
      // "Sheep Farm (silo)" → "Sheep Farm", "Cattle Farm (New World, silo)"
      // → "Cattle Farm (New World)".
      const stripped = t.replace(/ \(silo\)$/i, "").replace(/, silo\)$/i, ")");
      if (stripped !== t) {
        t = stripped;
        s = n;
      }
      s = Math.min(s, n);
      const irrigated = irrigationCapable(t) && typeof o.irrigated === "number" && Number.isInteger(o.irrigated)
        ? Math.min(o.irrigated,n) : 0;
      return {
        t,
        done: !!o?.done,
        ...(productivity ? { productivity } : {}),
        ...(n > 1 ? { n } : {}),
        ...(irrigated > 0 ? { irrigated } : {}),
        ...(s > 0 ? { s } : {}),
        ...(e > 0 ? { e } : {}),
        ...(o?.off ? { off: true as const } : {}),
      };
    })
    .filter((x) => x.t);
}

// island → building → placed item names. Names are the identity (they are what
// the game's own item card says), so the only cleaning needed is dropping
// blanks and duplicates; unknown building ids are kept rather than dropped, so
// a future pack that adds a fourth culture building doesn't lose a save made
// by a newer client. islandItems (M11b) is the same shape — island → socket id
// → placed names — and goes through this same parser.
function parseCulture(raw: unknown): Record<string, Record<string, string[]>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, Record<string, string[]>> = {};
  for (const [island, byB] of Object.entries(raw as Record<string, unknown>)) {
    if (!byB || typeof byB !== "object" || Array.isArray(byB)) continue;
    const b: Record<string, string[]> = {};
    for (const [bid, list] of Object.entries(byB as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      const seen = new Set<string>();
      const items: string[] = [];
      for (const raw of list) {
        const s = String(raw).trim();
        if (!s || seen.has(s.toLowerCase())) continue;
        seen.add(s.toLowerCase());
        items.push(s);
      }
      if (items.length) b[bid] = items;
    }
    if (Object.keys(b).length) out[island] = b;
  }
  return out;
}

// island → tier id → headcount (M8). Zero and junk counts are dropped, so an
// island nobody lives on leaves no key behind; unknown tier ids are kept, the
// same forward-compatibility call as parseCulture's unknown buildings.
/** island → good names (build 132). Trimmed, de-duped case-insensitively,
 *  and islands left with nothing ticked are dropped rather than stored empty. */
function parseIslandGoods(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string[]> = {};
  for (const [island, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    const goods: string[] = [];
    for (const g of list) {
      const t = String(g).trim();
      if (!t || seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase());
      goods.push(t);
    }
    if (goods.length) out[island] = goods;
  }
  return out;
}

function parseIslandPop(raw: unknown): Record<string, Record<string, number>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, Record<string, number>> = {};
  for (const [island, byT] of Object.entries(raw as Record<string, unknown>)) {
    if (!byT || typeof byT !== "object" || Array.isArray(byT)) continue;
    const tiers: Record<string, number> = {};
    for (const [tid, v] of Object.entries(byT as Record<string, unknown>)) {
      const n = Math.floor(Number(v));
      if (Number.isFinite(n) && n > 0) tiers[tid] = n;
    }
    if (Object.keys(tiers).length) out[island] = tiers;
  }
  return out;
}

function parseWorkforceBonus(value: unknown) {
  return value === 50 || value === 100 || value === 200 ? value : undefined;
}

function parseResourceTargets(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const entries = Object.entries(raw).filter(([, n]) =>
    Number.isSafeInteger(n) && n >= 0 && n <= 9999);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

// The M8 consumption knobs, clamped to what the calculator's own controls
// offer (cons slider 50–150, four 117 bands).
function parsePopCfg(raw: unknown): PopCfg {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as {
    cons?: unknown;
    lifestyle?: unknown;
    band?: unknown;
    romePacks?: unknown;
    supply?: Record<string, { basic?: unknown; wants?: unknown; lifestyle?: unknown }>;
  };
  const selection = (raw: unknown): "all" | string[] =>
    raw === "all" ? "all" : Array.isArray(raw)
      ? [...new Set(raw.filter((g): g is string => typeof g === "string" && !!g.trim()))] : [];
  const supply = Object.fromEntries<IslandSupply>(Object.entries(o.supply || {}).flatMap(([island, value]) => {
    if (!value || typeof value !== "object") return [];
    // Build 147 stored wants as a switch. Enabled includes future unlocks.
    const wants = value.wants === true || value.wants == null ? "all" : selection(value.wants);
    return [[island, { basic: value.basic !== false, wants, lifestyle: value.lifestyle === "local" ? "local" : selection(value.lifestyle) }]];
  }));
  const cons = Math.floor(Number(o.cons));
  const band = Math.floor(Number(o.band));
  return {
    ...(Object.keys(supply).length ? { supply } : {}),
    ...(typeof o.romePacks === "number" ? { romePacks: o.romePacks & 7 } : {}),
    cons: Number.isFinite(cons) ? Math.min(typeof o.romePacks === "number" ? 175 : 150, Math.max(50, cons)) : DEFAULT_POP_CFG.cons,
    lifestyle: !!o.lifestyle,
    band: band >= 0 && band <= 3 ? band : DEFAULT_POP_CFG.band,
  };
}

// The player's island-name list: strings, blanks dropped.
function parseIslands(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map(String).filter(Boolean) : [];
}

// island → linked plan snapshot. A plan is kept only when it has the two
// things that make it loadable: a name and a state object.
function parsePlans(raw: unknown): Record<string, IslandPlan> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).filter(([, v]) => {
      const o = v as { name?: unknown; st?: unknown };
      return !!o && typeof o.name === "string" && !!o.st && typeof o.st === "object";
    })
  ) as Record<string, IslandPlan>;
}

// island → region tag. Only non-empty strings survive.
function parseRegions(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).filter(
      ([, v]) => typeof v === "string" && v
    )
  ) as Record<string, string>;
}

function parseFleetOrder(raw: unknown): Pick<QuestItem, "fleet"> {
  const order = raw as QuestItem["fleet"];
  if (!order || typeof order.batch !== "string" || !TASK_ID.test(order.batch)) return {};
  const [after] = parseShips([order.after]);
  const [before] = parseShips([order.before]);
  if (!after || (order.before && before?.name !== after.name)) return {};
  const purchaseTitle = before?.bought && after.bought && typeof order.purchaseTitle === "string"
    ? order.purchaseTitle : undefined;
  return { fleet: { batch: order.batch, ...(before && { before }), after, ...(purchaseTitle && { purchaseTitle }) } };
}

// Stored quests back into QuestItems, tolerating every older shape (see the
// field comments on QuestItem). Timers that ran out while the data was at rest
// ring on the way in — the point of a timer is that the task comes back on its
// own.
function parseQuests(raw: unknown, sessions: number): QuestItem[] {
  if (!Array.isArray(raw)) return [];
  const quests = raw
    .map((x) => ({
      t: String(x?.t ?? ""),
      ...parseFleetOrder(x?.fleet),
      done: !!x?.done,
      added: Number(x?.added) || 0,
      ...(Number.isSafeInteger(x?.passed) && x.passed > 0 ? { passed: x.passed } : {}),
      ...(Number.isSafeInteger(x?.deferredAt) ? { deferredAt: x.deferredAt } : {}),
      // Items from before session-aging start aging from now.
      sess: Number.isFinite(Number(x?.sess)) ? Number(x.sess) : sessions,
      ...(x?.note ? { note: String(x.note) } : {}),
      ...(x?.w && !x?.done ? { w: true } : {}),
      ...(x?.wn ? { wn: String(x.wn) } : {}),
      ...(() => {
        const on = Array.isArray(x?.wb)
          ? [...new Set((x.wb as unknown[]).filter((b): b is string => typeof b === "string" && TASK_ID.test(b)))]
          : [];
        return on.length && !x?.done ? { wb: on } : {};
      })(),
      // Blockers by text, from before M14 stage 2b; a bare string is a
      // pre-build-70 single blocker.
      ...(() => {
        const on = parseBlockers(x?.wq);
        return on.length && !x?.done ? { wq: on } : {};
      })(),
      ...(Number(x?.wt) > 0 && !x?.done ? { wt: Number(x.wt) } : {}),
      ...(x?.wr && !x?.done
        ? { wr: (x.wr === "deps" ? "deps" : "timer") as "timer" | "deps" }
        : {}),
      ...(typeof x?.k === "string" && TASK_KEY.test(x.k) ? { k: x.k as string } : {}),
      ...(typeof x?.p === "string" && ORDER_KEY.test(x.p) ? { p: x.p as string } : {}),
      ...(typeof x?.id === "string" && TASK_ID.test(x.id) ? { id: x.id as string } : {}),
    }))
    .filter((x) => x.t);
  return ringTimers(healBlockers(quests));
}

function loadLocal(game: Game = "anno1800", id = ""): CompanionData {
  const k = (base: string) => skey(game, base, id);
  const openq: Record<string, string> = {};
  for (const key of OQ_KEYS) openq[key] = ls.get(k("anno_openq_" + key)) || "";
  const focus: Record<string, string> = {};
  for (const key of FOCUS_KEYS) focus[key] = ls.get(k("anno_focus_" + key)) || "";
  let shutdown: boolean[] = [];
  let parkinglot: string[] = [];
  let quests: QuestItem[] = [];
  try {
    const s = JSON.parse(ls.get(k("anno_shutdown_checks")) || "[]");
    if (Array.isArray(s)) shutdown = s.map(Boolean);
  } catch {}
  try {
    const p = JSON.parse(ls.get(k("anno_parkinglot")) || "[]");
    if (Array.isArray(p)) parkinglot = p.map(String);
  } catch {}
  const sessions = Math.max(0, Math.floor(Number(ls.get(k("anno_sessions"))) || 0));
  let islands: string[] = [];
  try {
    islands = parseIslands(JSON.parse(ls.get(k("anno_islands")) || "[]"));
  } catch {}
  let islandChecks: Record<string, CheckItem[]> = {};
  try {
    const ic = JSON.parse(ls.get(k("anno_island_checks")) || "{}");
    if (ic && typeof ic === "object" && !Array.isArray(ic))
      islandChecks = Object.fromEntries(
        Object.entries(ic).map(([k, v]) => [k, parseChecks(v)])
      );
  } catch {}
  let islandPlans: Record<string, IslandPlan> = {};
  try {
    islandPlans = parsePlans(JSON.parse(ls.get(k("anno_island_plans")) || "{}"));
  } catch {}
  let islandRegions: Record<string, string> = {};
  try {
    islandRegions = parseRegions(JSON.parse(ls.get(k("anno_island_regions")) || "{}"));
  } catch {}
  let islandCulture: Record<string, Record<string, string[]>> = {};
  try {
    islandCulture = parseCulture(JSON.parse(ls.get(k("anno_island_culture")) || "{}"));
  } catch {}
  let islandItems: Record<string, Record<string, string[]>> = {};
  try {
    islandItems = parseCulture(JSON.parse(ls.get(k("anno_island_items")) || "{}"));
  } catch {}
  let islandPop: Record<string, Record<string, number>> = {};
  try {
    islandPop = parseIslandPop(JSON.parse(ls.get(k("anno_island_pop")) || "{}"));
  } catch {}
  let islandTrade: Record<string, string[]> = {};
  try {
    islandTrade = parseIslandGoods(JSON.parse(ls.get(k("anno_island_trade")) || "{}"));
  } catch {}
  let popCfg: PopCfg = { ...DEFAULT_POP_CFG };
  try {
    popCfg = parsePopCfg(JSON.parse(ls.get(k("anno_pop_cfg")) || "{}"));
  } catch {}
  let ships: ShipItem[] = [];
  try {
    ships = parseShips(JSON.parse(ls.get(k("anno_ships")) || "[]"));
  } catch {}
  let islandLinks: TradeLink[] = [];
  try {
    islandLinks = parseLinks(JSON.parse(ls.get(k("anno_island_links")) || "[]"));
  } catch {}
  let userRecipes: UserRecipe[] = [];
  try {
    userRecipes = parseRecipes(JSON.parse(ls.get(k("anno_user_recipes")) || "[]"));
  } catch {}
  try {
    quests = parseQuests(JSON.parse(ls.get(k("anno_quests")) || "[]"), sessions);
  } catch {}
  return {
    openq,
    focus,
    shutdown,
    parkinglot,
    quests,
    sessions,
    islands,
    islandChecks,
    islandPlans,
    islandRegions,
    islandCulture,
    islandItems,
    islandPop,
    islandSetups: parseSetups(safeJSON(ls.get(k("anno_island_setups")))),
    islandTrade,
    goodsPlans: parseGoodsPlans(safeJSON(ls.get(k("anno_goods_plans")))),
    workforceBonus: parseWorkforceBonus(safeJSON(ls.get(k("anno_workforce_bonus")))),
    plannedSites: parseSites(safeJSON(ls.get(k("anno_planned_sites")))),
    resourceTargets: parseResourceTargets(safeJSON(ls.get(k("anno_resource_targets")))),
    popCfg,
    ships,
    islandLinks,
    userRecipes,
  };
}

function saveLocal(d: CompanionData, game: Game = "anno1800", id = "") {
  const k = (base: string) => skey(game, base, id);
  for (const key of OQ_KEYS) ls.set(k("anno_openq_" + key), d.openq[key] || "");
  for (const key of FOCUS_KEYS) ls.set(k("anno_focus_" + key), d.focus[key] || "");
  ls.set(k("anno_shutdown_checks"), JSON.stringify(d.shutdown));
  ls.set(k("anno_parkinglot"), JSON.stringify(d.parkinglot));
  ls.set(k("anno_quests"), JSON.stringify(d.quests));
  ls.set(k("anno_sessions"), String(d.sessions || 0));
  ls.set(k("anno_islands"), JSON.stringify(d.islands || []));
  ls.set(k("anno_island_checks"), JSON.stringify(d.islandChecks || {}));
  ls.set(k("anno_island_plans"), JSON.stringify(d.islandPlans || {}));
  ls.set(k("anno_island_regions"), JSON.stringify(d.islandRegions || {}));
  ls.set(k("anno_island_culture"), JSON.stringify(d.islandCulture || {}));
  ls.set(k("anno_island_items"), JSON.stringify(d.islandItems || {}));
  ls.set(k("anno_island_pop"), JSON.stringify(d.islandPop || {}));
  ls.set(k("anno_island_setups"), JSON.stringify(d.islandSetups || {}));
  ls.set(k("anno_island_trade"), JSON.stringify(d.islandTrade || {}));
  ls.set(k("anno_goods_plans"), JSON.stringify(d.goodsPlans ?? {}));
  ls.set(k("anno_workforce_bonus"), JSON.stringify(d.workforceBonus ?? 0));
  ls.set(k("anno_planned_sites"), JSON.stringify(d.plannedSites ?? []));
  ls.set(k("anno_resource_targets"), JSON.stringify(d.resourceTargets ?? {}));
  ls.set(k("anno_pop_cfg"), JSON.stringify(d.popCfg || DEFAULT_POP_CFG));
  ls.set(k("anno_ships"), JSON.stringify(d.ships || []));
  ls.set(k("anno_island_links"), JSON.stringify(d.islandLinks || []));
  ls.set(k("anno_user_recipes"), JSON.stringify(d.userRecipes || []));
}

const EMPTY_DATA: CompanionData = {
  openq: {},
  focus: {},
  shutdown: [],
  parkinglot: [],
  quests: [],
  sessions: 0,
  islands: [],
  islandChecks: {},
  islandPlans: {},
  islandRegions: {},
  islandCulture: {},
  islandItems: {},
  islandPop: {},
  islandSetups: {},
  islandTrade: {},
  popCfg: DEFAULT_POP_CFG,
  ships: [],
  islandLinks: [],
  userRecipes: [],
};

/** One game's saves: the list (never empty), which one is showing, and the
 *  data behind each. */
export interface GameSaves {
  list: SaveMeta[];
  cur: string;
  data: Record<string, CompanionData>;
}

function safeJSON(raw: string | null): unknown {
  try {
    return JSON.parse(raw || "null");
  } catch {
    return null;
  }
}

function parseSaveList(raw: unknown): SaveMeta[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SaveMeta[] = [];
  for (const x of raw) {
    const o = x as { id?: unknown; name?: unknown };
    if (typeof o?.id !== "string" || seen.has(o.id)) continue;
    seen.add(o.id);
    out.push({ id: o.id, name: String(o?.name ?? "").trim() || DEFAULT_SAVE_NAME });
  }
  return out;
}

/** Read every save of one game. A browser that predates saves has no list key,
 *  and yields the single "" save holding whatever sits on the bare keys — so an
 *  existing playthrough becomes "Main" without anything being moved. The list
 *  key, once written, is authoritative: a deleted "" save stays deleted. */
function loadGame(game: Game): GameSaves {
  const stored = parseSaveList(safeJSON(ls.get(savesKey(game))));
  const list = stored.length ? stored : [{ id: "", name: DEFAULT_SAVE_NAME }];
  const want = ls.get(curSaveKey(game)) ?? "";
  const data: Record<string, CompanionData> = {};
  for (const s of list) data[s.id] = residentDefaults(loadLocal(game, s.id), game);
  return { list, cur: list.some((s) => s.id === want) ? want : list[0].id, data };
}

function loadAllGames(): Record<Game, GameSaves> {
  return Object.fromEntries(GAMES.map((g) => [g.id, loadGame(g.id)])) as Record<Game, GameSaves>;
}

function saveGameList(game: Game, g: GameSaves) {
  ls.set(savesKey(game), JSON.stringify(g.list));
  ls.set(curSaveKey(game), g.cur);
}

function saveGame(game: Game, g: GameSaves) {
  saveGameList(game, g);
  for (const s of g.list) if (g.data[s.id]) saveLocal(g.data[s.id], game, s.id);
}

const EMPTY_GAME: GameSaves = {
  list: [{ id: "", name: DEFAULT_SAVE_NAME }],
  cur: "",
  data: { "": EMPTY_DATA },
};

// The synced blob stays 1800-shaped at the top level — an older client (or an
// older blob) round-trips unchanged — with 117 hanging off `g117`. Build 67
// adds every save under `saves`; the top-level fields stay a mirror of the
// first save, so a client that predates saves still finds the main playthrough.
// M12: `saves` is the per-game slot — it is keyed by game id, so a new game
// rides it with no blob change. The top level and `g117` are the two legacy
// mirrors from before `saves` existed; only 1800 and 117 have (or will ever
// need) one, since no older client knows any other game.
interface SyncBlob extends CompanionData {
  g117?: CompanionData;
  saves?: Partial<Record<Game, GameSaves>>;
}
function toBlob(all: Record<Game, GameSaves>): SyncBlob {
  const first = (g: GameSaves) => g.data[""] ?? g.data[g.cur] ?? EMPTY_DATA;
  return {
    ...first(all.anno1800),
    g117: first(all.anno117),
    saves: Object.fromEntries(GAMES.map((g) => [g.id, all[g.id]])),
  };
}
function fromBlob(blob: SyncBlob, local: Record<Game, GameSaves>): Record<Game, GameSaves> {
  const { g117, saves, ...rest } = blob;
  const norm = (d: CompanionData, game: Game) => residentDefaults({
    ...d,
    // Server blobs bypass loadLocal, so re-run item normalization (e.g. the
    // legacy "(silo)" name → silo-flag migration).
    islandChecks: Object.fromEntries(
      Object.entries(d.islandChecks || {}).map(([k, v]) => [k, parseChecks(v)])
    ),
    islandCulture: parseCulture(d.islandCulture),
    islandItems: parseCulture(d.islandItems),
    islandPop: parseIslandPop(d.islandPop),
    islandSetups: parseSetups(d.islandSetups),
    islandTrade: parseIslandGoods(d.islandTrade),
    goodsPlans: parseGoodsPlans(d.goodsPlans),
    workforceBonus: parseWorkforceBonus(d.workforceBonus),
    plannedSites: parseSites(d.plannedSites),
    resourceTargets: parseResourceTargets(d.resourceTargets),
    popCfg: parsePopCfg(d.popCfg),
    ships: parseShips(d.ships),
    islandLinks: parseLinks(d.islandLinks),
    userRecipes: parseRecipes(d.userRecipes),
    quests: ringTimers(healBlockers((d.quests || []).map(q => {
      const { fleet, ...rest } = q;
      return fleet ? { ...rest, ...parseFleetOrder(fleet) } : q;
    }))),
  }, game);
  const forGame = (game: Game, legacy: CompanionData | undefined): GameSaves => {
    const lo = local[game];
    const srv = saves?.[game];
    const list = parseSaveList(srv?.list);
    if (list.length) {
      const data: Record<string, CompanionData> = {};
      for (const s of list)
        data[s.id] = norm({ ...(lo.data[s.id] || EMPTY_DATA), ...(srv?.data?.[s.id] || {}) }, game);
      const cur = srv && list.some((s) => s.id === srv.cur) ? srv.cur : list[0].id;
      return { list, cur, data };
    }
    // A blob written before saves existed knows only the default one. Merge it
    // into "" and keep any saves this browser has, rather than dropping them.
    if (!legacy) return lo;
    return {
      list: lo.list.some((s) => s.id === "")
        ? lo.list
        : [{ id: "", name: DEFAULT_SAVE_NAME }, ...lo.list],
      cur: lo.cur,
      data: { ...lo.data, "": norm({ ...(lo.data[""] || EMPTY_DATA), ...legacy }, game) },
    };
  };
  // Which legacy mirror (if any) each game reads when the blob predates
  // `saves` — the top level is 1800's, `g117` 117's. A newer game has none:
  // its saves exist only under `saves`.
  const legacySlot: Partial<Record<Game, CompanionData | undefined>> = {
    anno1800: rest as CompanionData,
    anno117: g117,
  };
  return Object.fromEntries(
    GAMES.map((g) => [g.id, forGame(g.id, legacySlot[g.id])])
  ) as Record<Game, GameSaves>;
}

// M14 2c. Keep the acknowledged version across offline edits and reloads.
// The stamp travels with its copy so a missing/failed storage write cannot
// silently turn a different snapshot into the common ancestor.
type SyncBase = { updatedAt: number; saves: Record<Game, GameSaves> };
function rememberBase(updatedAt: number, saves: SyncBase["saves"]) {
  ls.set("anno_sync_base", JSON.stringify({ updatedAt, saves }));
  ls.set("anno_sync_ts", String(updatedAt));
}

function taskMerge(localTs: number, local: SyncBase["saves"], blob: SyncBlob) {
  const base = safeJSON(ls.get("anno_sync_base")) as SyncBase | null;
  if (!localTs || base?.updatedAt !== localTs || !base.saves || !blob.saves) return null;
  const remote = fromBlob(blob, local);
  const merged = mergeTaskEdits(base.saves, local, remote);
  if (!merged) return null;
  for (const { id } of GAMES) {
    for (const [sid, d] of Object.entries(merged[id].data)) {
      // A blocker can have finished on the other device while we were
      // adding the wait. Reuse the normal load and ordering rules.
      merged[id].data[sid] = tidyTasks({ ...d, quests: healBlockers(d.quests) });
    }
  }
  return { merged, remote };
}

// ---------- backup (M6) ----------

/** One save as a downloadable file: the wrapper says what it is holding —
 *  which app wrote it, which game and save it came from — and `data` is the
 *  save verbatim, retired Playbook/Session fields included, because an export
 *  that drops them isn't a backup. */
export interface SaveExport {
  app: "anno-planner";
  version: 1;
  game: Game;
  name: string;
  exportedAt: string;
  data: CompanionData;
}

export function makeSaveExport(game: Game, name: string, data: CompanionData): SaveExport {
  return {
    app: "anno-planner",
    version: 1,
    game,
    name,
    exportedAt: new Date().toISOString(),
    data,
  };
}

/** What an import needs to land: which game's list it belongs in, what to call
 *  it, and clean contents. */
export interface ParsedImport {
  game: Game;
  name: string;
  data: CompanionData;
}

/** A whole save out of an untrusted blob. An imported file is outside data —
 *  same trust level as the server's sync blob — so every field goes through
 *  the same parser loadLocal runs on its localStorage key, and unknown keys
 *  are dropped by construction: the result holds exactly CompanionData. */
function parseSaveData(raw: unknown): CompanionData {
  const o = (
    raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}
  ) as Record<string, unknown>;
  const strMap = (v: unknown, keys: readonly string[]) => {
    const src = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<
      string,
      unknown
    >;
    const out: Record<string, string> = {};
    for (const key of keys) out[key] = typeof src[key] === "string" ? (src[key] as string) : "";
    return out;
  };
  const sessions = Math.max(0, Math.floor(Number(o.sessions) || 0));
  const ic = (
    o.islandChecks && typeof o.islandChecks === "object" && !Array.isArray(o.islandChecks)
      ? o.islandChecks
      : {}
  ) as Record<string, unknown>;
  return {
    openq: strMap(o.openq, OQ_KEYS),
    focus: strMap(o.focus, FOCUS_KEYS),
    shutdown: Array.isArray(o.shutdown) ? o.shutdown.map(Boolean) : [],
    parkinglot: Array.isArray(o.parkinglot) ? o.parkinglot.map(String) : [],
    quests: parseQuests(o.quests, sessions),
    sessions,
    islands: parseIslands(o.islands),
    islandChecks: Object.fromEntries(Object.entries(ic).map(([k, v]) => [k, parseChecks(v)])),
    islandPlans: parsePlans(o.islandPlans),
    islandRegions: parseRegions(o.islandRegions),
    islandCulture: parseCulture(o.islandCulture),
    islandItems: parseCulture(o.islandItems),
    islandPop: parseIslandPop(o.islandPop),
    islandSetups: parseSetups(o.islandSetups),
    islandTrade: parseIslandGoods(o.islandTrade),
    goodsPlans: parseGoodsPlans(o.goodsPlans),
    workforceBonus: parseWorkforceBonus(o.workforceBonus),
    plannedSites: parseSites(o.plannedSites),
    resourceTargets: parseResourceTargets(o.resourceTargets),
    popCfg: parsePopCfg(o.popCfg),
    ships: parseShips(o.ships),
    islandLinks: parseLinks(o.islandLinks),
    userRecipes: parseRecipes(o.userRecipes),
  };
}

/** Validate + sanitize a parsed backup file. Null means "not ours": wrong app
 *  marker, a wrapper version this build doesn't know, or an unknown game —
 *  refused whole rather than half-imported. */
export function parseSaveExport(raw: unknown): ParsedImport | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as { app?: unknown; version?: unknown; game?: unknown; name?: unknown; data?: unknown };
  if (o.app !== "anno-planner" || o.version !== 1) return null;
  if (!isGame(o.game)) return null;
  if (!o.data || typeof o.data !== "object" || Array.isArray(o.data)) return null;
  return {
    game: o.game,
    name: String(o.name ?? "").trim() || "Imported save",
    data: residentDefaults(parseSaveData(o.data), o.game),
  };
}

// ---------- auth ----------

type AuthStatus = "loading" | "off" | "anon" | "authed";

interface AuthCtx {
  status: AuthStatus;
  db: boolean;
  login: (password: string) => Promise<boolean>;
  logout: () => Promise<boolean>;
}

const AuthContext = createContext<AuthCtx>({
  status: "loading",
  db: false,
  login: async () => false,
  logout: async () => false,
});

export function useAuth() {
  return useContext(AuthContext);
}

// ---------- companion ----------

interface CompanionCtx {
  data: CompanionData;
  /** Which game the Tracker is showing. Everything in `data` belongs to it. */
  game: Game;
  setGame: (g: Game) => void;
  /** The current game's saves — one per Anno save game, in menu order. */
  saves: SaveMeta[];
  /** Which one the Tracker is showing; "" is the original save. */
  saveId: string;
  setSave: (id: string) => void;
  /** Start an empty save and switch to it. */
  addSave: (name: string) => void;
  /** Copy the current save under a new name and switch to it. */
  duplicateSave: (name: string) => void;
  renameSave: (id: string, name: string) => void;
  /** Delete a save and its contents; refuses to remove the last one. */
  deleteSave: (id: string) => void;
  importIslands: (matches: IslandMatch[], known: Set<string>, guide?: boolean, snapshot?: Snapshot) => void;
  /** Land a parsed backup (parseSaveExport's output) as a NEW save of its
   *  game and show it — never overwriting the save you're on (M6). */
  importSave: (p: ParsedImport) => void;
  sync: "local" | "syncing" | "synced" | "error";
  retrySync: () => void;
  /** Build 196: the copies the server has kept of the whole synced state,
   *  newest first — null when the list could not be fetched. */
  listVersions: () => Promise<SaveVersion[] | null>;
  /** Make a kept copy the live one, here and on the server. The copy it
   *  replaces is kept too, so a restore can itself be undone. */
  restoreVersion: (id: number) => Promise<boolean>;
  setOpenq: (k: string, v: string) => void;
  setFocus: (k: string, v: string) => void;
  setShutdown: (i: number, v: boolean) => void;
  resetShutdown: () => void;
  addParking: (t: string) => void;
  removeParking: (i: number) => void;
  setFleetPurchase: (id: string, bought: boolean) => void;
  queueFleet: (tasks: FleetTask[], completed?: number, appendTo?: string) => void;
  reviseFleet: (original: QuestItem, task: FleetTask) => void;
  closeFleet: (batch: string, undo: boolean) => void;
  addQuest: (t: string, note?: string) => void;
  /** `built` (build 198): how many buildings ticking this records, when the
   *  row's counter says other than what the task asked for. */
  toggleQuest: (i: number, done: boolean, built?: number) => void;
  setQuestWaiting: (i: number, w: boolean) => void;
  setQuestWaitNote: (i: number, wn: string) => void;
  /** Reword a task in place (build 139 — the 🏝 on a row retags it). */
  renameQuest: (i: number, t: string) => void;
  /** Wait on another task, named by its text (stored as its id). Parks the
   *  quest if it wasn't already. */
  addQuestBlocker: (i: number, blocker: string, create?: boolean) => void;
  /** Stop waiting on the task with this id. */
  removeQuestBlocker: (i: number, blockerId: string) => void;
  /** Park a task on the clock: `minutes` from now, or null to cancel. */
  setQuestTimer: (i: number, minutes: number | null) => void;
  /** Drop the ⏰ mark left by a timer that rang. */
  clearQuestRang: (i: number) => void;
  removeQuest: (i: number) => void;
  /** Build 163: "not doing this on that island" — removes an automatic task
   *  and stops it (and, for a build task, its whole chain) being asked again. */
  skipQuest: (i: number) => void;
  swapQuests: (i: number, j: number, visible?: number[]) => void;
  chainUnlock: (island: string) => void;
  chainQuests: (ids: string[]) => void;
  moveQuestAfter: (from: number, to: number) => void;
  /** Drop the completed tasks — all of them, or one island's. */
  clearDoneQuests: (island?: string) => void;
  /** Build 171: drop every open task the app wrote itself — all of them, or
   *  one island's. ⟳ Catch up brings back whatever is still owed. */
  clearAutoQuests: (island?: string) => void;
  addIsland: (name: string, seed?: string[], region?: string, purpose?: IslandSetup["purpose"], roles?: IslandSetup["responsibilities"]) => void;
  applyEmpireSetup: (before: Location[], draft: Location[]) => void;
  applyRegionalPlan: (before: RegionalPlan, draft: RegionalPlan) => void;
  setDistribution: (hub: string, extras: string[], enabled?: boolean, selective?: boolean) => void;
  setIslandSetup: (island: string, patch: Partial<IslandSetup>) => void;
  setIslandRegion: (island: string, region: string | null) => void;
  unlinkChart: (name:string) => void;
  renameIsland: (old:string,name:string) => void;
  removeIsland: (name: string) => void;
  addIslandCheck: (island: string, t: string, n?: number) => void;
  toggleIslandCheck: (island: string, i: number, v: boolean) => void;
  removeIslandCheck: (island: string, i: number) => void;
  bumpIslandCheck: (island: string, i: number, delta: 1 | -1) => void;
  setProductivity: (island: string, i: number, mod?: Productivity) => void;
  recordBuilt: (island: string, building: string, count: number, newSilos?: number) => void;
  undoBuild: (island: string, after: CheckItem[], before: CheckItem[]) => void;
  setIrrigated: (island: string, i: number, count: number) => void;
  setIslandSilo: (island: string, i: number, count: number) => void;
  setIslandElec: (island: string, i: number, count: number) => void;
  /** Pause (or resume) a built line (build 129) — off means the ledger skips it. */
  setIslandOff: (island: string, i: number, off: boolean) => void;
  seedIslandChecks: (island: string, seed: { t: string; n: number }[]) => void;
  setIslandPlan: (island: string, plan: IslandPlan | null) => void;
  /** Put a culture item into (or take it out of) an island's zoo/museum/
   *  garden. `item` is the piece's display name, as the pack lists it. */
  setIslandCulture: (
    island: string,
    building: string,
    item: string,
    on: boolean
  ) => void;
  /** Empty one culture building on one island. */
  clearIslandCulture: (island: string, building: string) => void;
  /** Socket (or unsocket) a specialist item in one of an island's item
   *  buildings (M11b). `socket` is the pack's socket id ("tu"|"th"|"hm"|"al");
   *  `item` is the item's display name — free text the pack doesn't know is
   *  stored too, for items newer than the pack. */
  setIslandItem: (island: string, socket: string, item: string, on: boolean) => void;
  /** Empty one socket building on one island. */
  verifyBuilding: (island: string, name: string, count: number | null) => void;
  clearIslandItems: (island: string, socket: string) => void;
  /** Add ordinary houses and their expected occupants in one edit. */
  addHouses: (island: string, tier: string, count: number, starting?: number, average?: number) => void;
  /** Set one tier's headcount on one island (M8). 0 clears the entry. */
  setIslandPop: (island: string, tid: string, count: number) => void;
  /** Build 154: queue the shortfalls and passed unlocks that predate the watching. */
  addMaintenance: (island:string,good:string) => void;
  catchUp: (island?: string | null) => void;
  setGoodsPlan: (name: string, patch: GoodsPlan) => void;
  setWorkforceBonus: (value: number) => void;
  setResourceTargets: (values: Record<string, number>) => void;
  /** Adjust the save-wide consumption knobs residents are fed at (M8). */
  setPopCfg: (patch: Partial<PopCfg>) => void;
  /** Fleet list (build 75). Ships are named, so `name` is the row's identity;
   *  re-adding a name you already have is refused rather than silently
   *  duplicating it. */
  addShip: (name: string, type?: string, route?: Required<Pick<ShipItem, "doing" | "from" | "to" | "cargo">> & Pick<ShipItem,"collection">) => void;
  setShip: (i: number, patch: Partial<ShipItem>) => void;
  removeShip: (i: number) => void;
  /** Link a good's flow between two islands (build 96): the source ledger
   *  shows it exported, the destination's deficit stops alarming. */
  addIslandLink: (good: string, from: string, to: string, tpm?: number) => void;
  /** Build 186: `from` is asked to MAKE what `to` lacks of this good. */
  makeOn: (good: string, from: string, to: string) => void;
  removeIslandLink: (good: string, from: string, to: string) => void;
  /** Tick a good off as bought in from outside this island's network (build
   *  132) — a Docklands contract or any off-map supply. Toggles: ticking
   *  quiets the ledger's ⚠ for it, unticking asks again. */
  toggleIslandTrade: (island: string, good: string) => void;
  /** Set or clear (null) a link's t/min cap — see TradeLink.tpm. */
  setIslandLinkCap: (good: string, from: string, to: string, tpm: number | null) => void;
  /** Teach (or correct) one building's production numbers (M13) — packless
   *  games only. Upserts by building name, the key the inventory matches. */
  saveUserRecipe: (r: UserRecipe) => void;
  /** Forget a taught building's numbers. */
  removeUserRecipe: (building: string) => void;
  /** Replace the save's 🗒 notes. The field is the Playbook era's parking lot
   *  (build 38 removed its UI, storage and sync never stopped carrying it) —
   *  revived as a plain notes-to-self list on the Tasks tab. */
  setNotes: (notes: string[]) => void;
}

/** One kept copy of the synced state (build 196). `kind`: "auto" = how things
 *  stood before a session's first save, "aside" = a device's unsaved copy that
 *  gave way to a newer one, "restore" = what a restore replaced. */
export interface SaveVersion {
  id: number;
  kind: string;
  note: string;
  at: number;
}

const CompanionContext = createContext<CompanionCtx | null>(null);

export function useCompanion(): CompanionCtx {
  const c = useContext(CompanionContext);
  if (!c) throw new Error("useCompanion outside provider");
  return c;
}

// A single atomic checkpoint pairs the exact local copy with its server base.
// Older tabs write the legacy per-field keys but cannot change this checkpoint.
const CHECKPOINT = "anno_planner_checkpoint";
type Checkpoint = SyncBase & { dirty: boolean; revision: string };

function useSaveGuard() {
  const [warning, setWarning] = useState("");
  const [blocked, setBlocked] = useState(false);
  const guard = useRef<ReturnType<typeof createGuard> | null>(null);
  function createGuard() {
    let raw: string | null = null;
    let stopped = false;
    let copy: Checkpoint;
    function stop(message: string) {
      stopped = true;
      queueMicrotask(() => { setBlocked(true); setWarning(message); });
      return false;
    }
    const failed = () => stop("The browser could not verify the local save. Editing has stopped. Check available browser storage before reloading.");
    function current() {
      if (stopped || !copy) return false;
      try {
        return localStorage.getItem(CHECKPOINT) === raw ||
          stop("Another tab changed this planner. Editing here has stopped to protect the newer save. Reload before continuing.");
      } catch { return failed(); }
    }
    function load() {
      try {
        raw = localStorage.getItem(CHECKPOINT);
        if (raw !== null) {
          const saved: Checkpoint = JSON.parse(raw);
          if (!saved?.saves || !Number.isSafeInteger(saved.updatedAt) || !saved.revision ||
              !GAMES.every(g => saved.saves[g.id]?.data?.[saved.saves[g.id].cur])) throw Error();
          copy = { ...saved, saves: fromBlob(toBlob(saved.saves), saved.saves) };
        } else {
          copy = { saves: loadAllGames(), updatedAt: Number(ls.get("anno_sync_ts") || 0),
            dirty: ls.get("anno_dirty") === "1", revision: "" };
        }
        return copy.saves;
      } catch { failed(); }
    }
    function write(saves: SyncBase["saves"], dirty: boolean, updatedAt = copy.updatedAt) {
      if (!current()) return false;
      try {
        const next = { saves, dirty, updatedAt, revision: newSaveId() };
        const value = JSON.stringify(next);
        if (!current()) return false;
        localStorage.setItem(CHECKPOINT, value);
        raw = value;
        if (!current()) return false;
        copy = next;
        return true;
      } catch { return failed(); }
    }
    return { load, current, write, get copy() { return copy; }, get protected() { return raw !== null; } };
  }
  const gate = guard.current ??= createGuard();
  useEffect(() => {
    const check = (e: StorageEvent) => { if (!e.key || e.key === CHECKPOINT) gate.current(); };
    const resume = () => { gate.current(); };
    window.addEventListener("storage", check);
    window.addEventListener("pageshow", resume);
    return () => {
      window.removeEventListener("storage", check);
      window.removeEventListener("pageshow", resume);
    };
  }, [gate]);
  useEffect(() => {
    if (!warning || blocked) return;
    const timer = window.setTimeout(() => setWarning(""), 12000);
    return () => window.clearTimeout(timer);
  }, [warning, blocked]);
  return { gate, warn: setWarning, banner: warning && (
    <div role="alert" className="fixed inset-x-0 top-0 z-[9999] flex items-center justify-center gap-3 bg-[#582e29] p-4 text-white">
      <strong>{warning}</strong>
      {blocked && <a className="underline text-white" href="" onClick={e => {
        e.preventDefault();
        window.location.reload();
      }}>Reload planner</a>}
    </div>
  ), blocked };
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const {gate, warn, banner, blocked} = useSaveGuard();
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [db, setDb] = useState(false);
  // Both games are held at once, with all their saves: the Tracker shows one,
  // but a sync push has to carry everything or switching games (or saves) would
  // clobber the other's server copy.
  const [all, setAll] = useState<Record<Game, GameSaves>>(
    () => Object.fromEntries(GAMES.map((g) => [g.id, EMPTY_GAME])) as Record<Game, GameSaves>
  );
  const [game, setGameState] = useState<Game>("anno1800");
  const gs = all[game];
  const data = gs.data[gs.cur] ?? EMPTY_DATA;
  // Point a packless game's ledger index at this save's taught recipes (M13)
  // BEFORE any child renders — everything downstream (datalists, itemGood,
  // islandLedger) then sees them with no wiring of its own. Signature-cached
  // in ledger.ts, so on most renders this is a string compare; pack games
  // return immediately.
  teachRecipes(game, data.userRecipes || []);
  const [sync, setSync] = useState<CompanionCtx["sync"]>("local");
  const pushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canSync = useRef(false);

  // Initial local load + auth probe.
  useEffect(() => {
    const initial = gate.load();
    if (!initial) return;
    setAll(initial);
    const g = ls.get(GAME_KEY);
    // A stored game that has since been hidden (build 116) has no switcher
    // chip to leave by, so it restores to the default instead. Its data stays
    // put and comes back with the chip if the game is ever unhidden.
    if (isGame(g) && !GAMES.find((x) => x.id === g)?.hidden) setGameState(g);
    (async () => {
      try {
        const r = await fetch("/api/auth");
        const j = await r.json();
        setDb(!!j.db);
        if (!j.auth || !j.db) return setStatus("off");
        setStatus(j.authed ? "authed" : "anon");
      } catch {
        setStatus("off");
      }
    })();
  }, []);

  // Build 196 — sync safety. Three things changed here:
  //  · a push names the server copy it was based on (`base`); the server
  //    refuses it (409) if a newer one exists, and `reconcile` sorts it out;
  //  · M14 2c rebases independent task edits onto the latest save. If
  //    they conflict, keep the local copy in History before adopting the
  //    server copy. If History fails, leave both copies alone.
  //  · the app looks again whenever the tab comes back into view.
  const pushSeq = useRef(0);
  const pending = useRef(false);
  const reconcileRef = useRef<(pushAnyway: boolean, conflict?: boolean) => Promise<void>>(async () => {});

  const adopt = useCallback((blob: SyncBlob, updatedAt: number) => {
    if (pushTimer.current) clearTimeout(pushTimer.current);
    pushTimer.current = null;
    pending.current = false;
    pushSeq.current++;
    if (!gate.current()) return;
    const merged = fromBlob(blob, gate.copy.saves);
    if (!gate.write(merged, false, updatedAt)) return;
    setAll(merged);
    for (const g of GAMES) saveGame(g.id, merged[g.id]);
    rememberBase(updatedAt, merged);
    ls.set("anno_dirty", "");
    setSync("synced");
  }, []);

  // Queue a second edit behind an in-flight PUT so it uses the acknowledged
  // version of the first edit, even on slow connections.
  const inFlight = useRef(Promise.resolve());
  const push = useCallback((next: Record<Game, GameSaves>) => {
    if (!canSync.current) return;
    if (pushTimer.current) clearTimeout(pushTimer.current);
    const seq = ++pushSeq.current;
    pending.current = true;
    const send = async () => {
      if (seq !== pushSeq.current || !canSync.current || !gate.current()) return;
      try {
        setSync("syncing");
        const r = await fetch("/api/state", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            data: toBlob(next),
            base: gate.copy.updatedAt, protocol: "tab-base-v1",
          }),
        });
        if (!gate.current()) return;
        if (r.status === 409) {
          // Someone else saved since this device last looked.
          if (seq !== pushSeq.current) return;
          pending.current = false;
          return reconcileRef.current(false, true);
        }
        if (!r.ok) throw new Error(String(r.status));
        const j = await r.json();
        if (!gate.current()) return;
        // An earlier PUT can finish while the next edit is still queued.
        // Acknowledge its version without replacing the pending edit.
        if (!gate.write(gate.copy.saves, seq !== pushSeq.current && gate.copy.dirty, j.updatedAt)) return;
        rememberBase(j.updatedAt, next);
        // An edit made while this was in the air has its own push coming.
        if (seq === pushSeq.current) {
          ls.set("anno_dirty", "");
          pending.current = false;
          setSync("synced");
        }
      } catch {
        if (seq !== pushSeq.current || !gate.current()) return;
        pending.current = false;
        ls.set("anno_dirty", "1");
        setSync("error");
      }
    };
    pushTimer.current = setTimeout(() => {
      pushTimer.current = null;
      inFlight.current = inFlight.current.then(send);
    }, 1200);
  }, []);

  // On first connection, migrate older saves. Reopening a clean, protected
  // copy must not invalidate a different tab merely by visiting the planner.
  const reconcile = useCallback(
    async (pushAnyway: boolean, conflict = false) => {
      try {
        if (!gate.current()) return;
        setSync("syncing");
        const seq = pushSeq.current;
        const r = await fetch("/api/state");
        if (!r.ok) throw new Error(String(r.status));
        const j = await r.json();
        if (!gate.current() || (canSync.current && seq !== pushSeq.current)) return;
        const { updatedAt: localTs, dirty, saves: local } = gate.copy;
        canSync.current = true;
        // Copy once before switching keys. An old standalone page must not
        // overwrite tasks or island data on the next offline reconnect.
        if (ls.get("anno_tracker_split") !== "1") {
          ls.set("anno_tracker_split", "1");
          if (local.anno1800.data[""]) saveLocal(local.anno1800.data[""]);
        }
        // A rejected base can also be ahead of a restored database. Preserve
        // local edits and adopt the server version instead of retrying forever.
        if (j.data && (j.updatedAt > localTs || (conflict && j.updatedAt !== localTs))) {
          if (dirty) {
            const match = j.updatedAt > localTs && taskMerge(localTs, local, j.data);
            if (match) {
              // Rebase on the exact server copy. Keep the merged work dirty
              // until its own conditional PUT succeeds, including on reload.
              if (!gate.write(match.merged, true, j.updatedAt)) return;
              setAll(match.merged);
              for (const g of GAMES) saveGame(g.id, match.merged[g.id]);
              rememberBase(j.updatedAt, match.remote);
              push(match.merged);
              return;
            }
            const a = await fetch("/api/state/history", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ data: toBlob(local) }),
            });
            // Could not keep this device's edits — so do not discard them.
            if (!a.ok) throw new Error("aside " + a.status);
            if (seq !== pushSeq.current) return;
          }
          adopt(j.data as SyncBlob, j.updatedAt);
        } else if (dirty || !j.data || (pushAnyway && !gate.protected)) {
          push(local);
        } else {
          setSync("synced");
        }
      } catch {
        setSync("error");
      }
    },
    [adopt, push]
  );
  reconcileRef.current = reconcile;

  // The debounce window is part of syncing. Report queued edits after
  // the state update commits, before the delayed request starts.
  useEffect(() => {
    if (pending.current && status === "authed") setSync("syncing");
  }, [all, status]);

  // On sign-in: reconcile local vs server.
  useEffect(() => {
    if (status !== "authed") {
      canSync.current = false;
      return;
    }
    void reconcile(true);
  }, [status, reconcile]);

  // Coming back to the tab: another device may have saved since. Skipped
  // while a save of our own is on its way — that one is checked by the server.
  useEffect(() => {
    if (status !== "authed") return;
    const look = () => {
      if (document.visibilityState === "visible" && canSync.current && !pending.current)
        void reconcile(false);
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [status, reconcile]);

  const update = useCallback(
    // `auto` (build 196): a correction the app makes by itself (on load, a
    // timer ringing) — saved like any edit, but NOT counted as your unsaved
    // work, so it can never be the reason an old copy beats a newer one.
    (fn: (d: CompanionData) => CompanionData, auto?: boolean) => {
      setAll((prev) => {
        if (!gate.current()) return prev;
        const g = prev[game];
        const cur = g.cur;
        const was = g.data[cur] ?? EMPTY_DATA;
        // Build 144: an edit that moves an island's shortfalls writes (or
        // rewords, or ticks) the matching "build N× …" tasks in the same step.
        // Build 162: a Commuter Pier going up on a no-housing island is when
        // its "move the residents out" task appears.
        // Build 174: …and a milestone that moved on goes behind what it opened.
        // M14 2b: …and the list's keys, links and order keys are put in step.
        // Settle the construction first so the added population cannot turn
        // a completed building into a withdrawn demand task.
        const changed = fn(was);
        if (changed === was) return prev;
        const supplied = withBuildTasks(was, changed.ships===was.ships && changed.islandLinks===was.islandLinks
          ? changed : syncPickupLinks(changed), game);
        const edited = withBuildTasks(supplied, autoPopulation(was, supplied, game), game);
        const ordered = growthLast(was, pierChanged(was, edited, game));
        const tracked = game === "anno1800" ? rememberSupply(was, promotionOrder(was, ordered)) : ordered;
        const counted = game === "anno1800" && !auto ? recordPasses(was, tracked) : tracked;
        const one = refreshAudit(was, tidyTasks(counted, was));
        const next = {
          ...prev,
          [game]: { ...g, data: { ...g.data, [cur]: one } },
        } as Record<Game, GameSaves>;
        if (!gate.write(next, !auto || gate.copy.dirty)) return prev;
        saveLocal(one, game, cur);
        if (!auto) ls.set("anno_dirty", "1");
        if (canSync.current) push(next);
        return next;
      });
    },
    [push, game]
  );

  // Build 157: an island nobody lives on yet is told its first milestone —
  // on load as much as on creation, so one made before this existed gets it
  // too. Once per island; seedGrowth hands back `data` itself when idle.
  useEffect(() => {
    if (seedGrowth(data, game) !== data) update((d) => seedGrowth(d, game), true);
  }, [data, game, update]);

  // M14 stages 1–2: every island and every task carries a permanent id, and
  // this effect is the one place they are handed out — to anything without
  // one (made before ids existed, arriving in an old blob, or just written by
  // one of the many task writers) and to the LATER holder of an id used
  // twice. In EVERY save of every game, so no save has to be opened first.
  // The app's own edit: saved, never counted as an unsaved change of yours.
  // Ids are minted in the effect body, never in the updater.
  // M14 2b: the same pass keeps every save's task list tidy (`tidyTasks`) —
  // keys on the app's own tasks, blockers linked by id, order keys in step —
  // which is what moves a save from before 2b across, once, on load.
  useEffect(() => {
    const isles: Record<string, string> = {};
    const tasks: Record<string, string> = {};
    const key = (g: Game, sid: string, x: string | number) => `${g}\n${sid}\n${x}`;
    const seen = new Set<string>();
    let untidy = false;
    for (const g of GAMES)
      for (const [sid, d] of Object.entries(all[g.id]?.data || {})) {
        if (tidyTasks(d) !== d) untidy = true;
        for (const n of d.islands || []) {
          const id = d.islandSetups?.[n]?.id;
          if (!id || seen.has(id)) isles[key(g.id, sid, n)] = newIslandId();
          else seen.add(id);
        }
        (d.quests || []).forEach((q, i) => {
          if (!q.id || seen.has(q.id)) tasks[key(g.id, sid, i)] = newTaskId();
          else seen.add(q.id);
        });
      }
    if (!Object.keys(isles).length && !Object.keys(tasks).length && !untidy) return;
    setAll((prev) => {
      if (!gate.current()) return prev;
      const next = { ...prev };
      const had = new Set<string>();
      for (const g of GAMES) {
        const gs = prev[g.id];
        if (!gs) continue;
        const data = { ...gs.data };
        let changed = false;
        for (const [sid, d] of Object.entries(gs.data)) {
          let hit = false;
          const islandSetups = { ...(d.islandSetups || {}) };
          for (const n of d.islands || []) {
            const cur = islandSetups[n]?.id;
            if (cur && !had.has(cur)) {
              had.add(cur);
              continue;
            }
            const id = isles[key(g.id, sid, n)];
            if (!id) continue;
            islandSetups[n] = { ...islandSetups[n], id };
            hit = true;
          }
          const quests = (d.quests || []).map((q, i) => {
            if (q.id && !had.has(q.id)) {
              had.add(q.id);
              return q;
            }
            const id = tasks[key(g.id, sid, i)];
            if (!id) return q;
            hit = true;
            const { id: _old, ...rest } = q;
            return { ...rest, id };
          });
          const tidy = tidyTasks(hit ? { ...d, islandSetups, quests } : d);
          if (tidy === d) continue;
          data[sid] = tidy;
          changed = true;
        }
        if (changed) next[g.id] = { ...gs, data };
      }
      if (!gate.write(next, gate.copy.dirty)) return prev;
      for (const g of GAMES) if (next[g.id] !== prev[g.id]) saveGame(g.id, next[g.id]);
      if (canSync.current) push(next);
      return next;
    });
  }, [all, push, gate]);

  useEffect(() => {
    if (recipeWaits(data, game) === data.quests) return;
    update(d => ({ ...d, quests: recipeWaits(d, game) }), true);
  }, [data, game, update]);

  useEffect(() => {
    if (game !== "anno1800" || !data.quests.some(q => upgradeChoice(q) !== q)) return;
    update(d => ({ ...d, quests: d.quests.map(upgradeChoice) }), true);
  }, [data, game, update]);

  // Build 175: Trade Union / Town Hall / Arctic Lodge unlock tasks are no
  // longer written; ones an earlier build queued are withdrawn on load.
  useEffect(() => {
    if (!placedTasks(data).length) return;
    update((d) => {
      let quests = d.quests;
      for (const t of placedTasks(d)) {
        quests = freeBlockedBy(quests.filter((q) => q !== t), t);
      }
      return { ...d, quests };
    }, true);
  }, [data, update]);

  // A timed delivery can fall behind even with the original import task done.
  useEffect(() => {
    if (game !== "anno1800" || !deliveryTaskPlan(data)) return;
    update(d => {
      const result = deliveryTaskPlan(d);
      if (!result) return d;
      const { plan, retire } = result;
      const next = applyTaskPlan(d, plan);
      if (!retire.length) return next;
      const titles = new Set(retire.map(q => q.t));
      return { ...next, quests: next.quests.map(q =>
        q.done && titles.has(q.t) && retire.some(old => old.note === q.note && old.t === q.t)
          ? { ...q, note: undefined } : q) };
    }, true);
  }, [data, game, update]);

  // Growth may stop while the residents and factories still need supplies.
  useEffect(() => {
    if (game !== "anno1800" || !supplyOrders(data)) return;
    update(d => {
      const orders = supplyOrders(d);
      if (!orders) return d;
      const next = { ...d, islandSetups: orders.setups };
      return orders.add.length ? applyTaskPlan(next, { add: orders.add, retext: [], done: [], drop: [] }, game) : next;
    }, true);
  }, [data, game, update]);

  // Build 181: the app's own build tasks are brought back in line with the
  // ledger on load — a count reworded, a task nothing asks for withdrawn.
  useEffect(() => {
    const stale = staleBuildTasks(data, game);
    if (!stale.retext.length && !stale.drop.length && !stale.done.length) return;
    update((d) => applyTaskPlan(d, staleBuildTasks(d, game)), true);
  }, [data, game, update]);

  // Save-list edits (add / rename / delete / switch). Same persistence path as
  // `update`, but they rewrite the list rather than one save's contents.
  const updateSaves = useCallback(
    (fn: (g: GameSaves) => GameSaves) => {
      setAll((prev) => {
        if (!gate.current()) return prev;
        const g = fn(prev[game]);
        const next = { ...prev, [game]: g } as Record<Game, GameSaves>;
        if (!gate.write(next, true)) return prev;
        saveGame(game, g);
        ls.set("anno_dirty", "1");
        if (canSync.current) push(next);
        return next;
      });
    },
    [push, game]
  );

  // Waiting timers run here rather than in the Tracker, so the clock keeps
  // going while you're on the calculator tab — and the second one is up, its
  // task belongs back in the open list whether or not anyone is looking. Only
  // the showing save ticks live; timers in the others ring when you open them.
  useEffect(() => {
    if (!data.quests.some((q) => !q.done && q.w && q.wt)) return;
    const id = setInterval(() => {
      const now = Date.now();
      if (data.quests.some((q) => !q.done && q.w && q.wt && q.wt <= now))
        update((d) => ({ ...d, quests: ringTimers(d.quests, now) }), true);
    }, 1000);
    return () => clearInterval(id);
  }, [data.quests, update]);

  const setGame = useCallback((g: Game) => {
    setGameState(g);
    ls.set(GAME_KEY, g);
  }, []);

  const companion = useMemo<CompanionCtx>(
    () => ({
      data,
      game,
      setGame,
      saves: gs.list,
      saveId: gs.cur,
      // A snapshot already describes what was built. Bypass update's task
      // generation, including check-ins, while keeping normal persistence.
      importIslands: (matches, known, guide, snapshot) => {
        if (game !== "anno1800" || !matches.length) return;
        updateSaves((g) => {
          if (g.cur !== gs.cur) return g;
          const was = g.data[g.cur] ?? EMPTY_DATA;
          const next = residentDefaults(mergeIslands(was, matches, known), game);
          if (guide) {
            const planned = guideImport(snapshot ? mergeFleet(next, matches, snapshot) : next, game, matches);
            const one = refreshAudit(was, tidyTasks(planned, was));
            return { ...g, data: { ...g.data, [g.cur]: one } };
          }
          const gone = new Set(importedTasks(was, matches));
          next.quests = was.quests.filter(q => !gone.has(q));
          for (const q of gone) next.quests = freeBlockedBy(next.quests, q);
          const one = refreshAudit(was, tidyTasks(next, was));
          return { ...g, data: { ...g.data, [g.cur]: one } };
        });
      },
      setSave: (id) =>
        updateSaves((g) => (g.list.some((s) => s.id === id) ? { ...g, cur: id } : g)),
      // The id is made OUTSIDE the updater (build 175): React's dev StrictMode
      // runs an updater twice, and an id minted inside it came out different
      // each time — the list on disk got one, the save in memory the other,
      // so a new save's contents vanished on the next reload.
      addSave: (name) => {
        const id = newSaveId();
        updateSaves((g) => {
          return {
            list: [...g.list, { id, name: name.trim() || `Save ${g.list.length + 1}` }],
            cur: id,
            data: { ...g.data, [id]: EMPTY_DATA },
          };
        });
      },
      duplicateSave: (name) => {
        const id = newSaveId();
        updateSaves((g) => {
          const from = g.list.find((s) => s.id === g.cur)?.name ?? DEFAULT_SAVE_NAME;
          return {
            list: [...g.list, { id, name: name.trim() || `${from} copy` }],
            cur: id,
            data: { ...g.data, [id]: stripIds(g.data[g.cur] ?? EMPTY_DATA) },
          };
        });
      },
      renameSave: (id, name) =>
        updateSaves((g) => ({
          ...g,
          list: g.list.map((s) => (s.id === id ? { ...s, name: name.trim() || s.name } : s)),
        })),
      deleteSave: (id) =>
        updateSaves((g) => {
          if (!g.list.some((s) => s.id === id)) return g;
          // saveGame only writes the surviving saves, so blank this one's keys
          // by hand. For "" that also empties what /legacy.html reads.
          saveLocal(EMPTY_DATA, game, id);
          // Deleting the only save empties it instead of leaving nothing to
          // show — you finish a playthrough and start the next one on a clean
          // tracker. It comes back as the unnamed "" save, so a browser that
          // predates saves (and /legacy.html) reads the fresh one too.
          if (g.list.length < 2) {
            if (id) saveLocal(EMPTY_DATA, game, "");
            return EMPTY_GAME;
          }
          const list = g.list.filter((s) => s.id !== id);
          const data = { ...g.data };
          delete data[id];
          return { list, cur: g.cur === id ? list[0].id : g.cur, data };
        }),
      // Not through updateSaves, which is bound to the game being shown — a
      // backup lands in ITS OWN game's list, which may be the other one.
      importSave: ({ game: g, name, data: raw }) => {
        const id = newSaveId();
        const d = residentDefaults(stripIds(raw), g);
        setAll((prev) => {
          const gsave = prev[g];
          // The save you're on is never touched: a name clash makes a new
          // "(imported)" sibling rather than replacing anything.
          const taken = new Set(gsave.list.map((s) => s.name.toLowerCase()));
          let final = name;
          if (taken.has(final.toLowerCase())) final = `${name} (imported)`;
          for (let n = 2; taken.has(final.toLowerCase()); n++)
            final = `${name} (imported ${n})`;
          const gnext: GameSaves = {
            list: [...gsave.list, { id, name: final }],
            cur: id,
            data: { ...gsave.data, [id]: d },
          };
          const next = { ...prev, [g]: gnext } as Record<Game, GameSaves>;
          if (!gate.write(next, true)) return prev;
          saveGame(g, gnext);
          ls.set("anno_dirty", "1");
          if (canSync.current) push(next);
          return next;
        });
        if (g !== game) setGame(g);
      },
      sync,
      retrySync: () => {
        if (status === "authed" && sync === "error" && !pending.current)
          void reconcile(!canSync.current);
      },
      listVersions: async () => {
        try {
          const r = await fetch("/api/state/history");
          if (!r.ok) return null;
          const j = await r.json();
          return Array.isArray(j.versions) ? (j.versions as SaveVersion[]) : null;
        } catch {
          return null;
        }
      },
      restoreVersion: async (id) => {
        if (!gate.current() || gate.copy.dirty) return false;
        const revision = gate.copy.revision;
        try {
          const r = await fetch("/api/state/history", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ restore: id, base: gate.copy.updatedAt, protocol: "tab-base-v1" }),
          });
          if (!r.ok) return false;
          const j = await r.json();
          if (!gate.current() || gate.copy.revision !== revision) {
            void reconcile(false);
            return false;
          }
          adopt(j.data as SyncBlob, j.updatedAt);
          return gate.current();
        } catch {
          return false;
        }
      },
      setOpenq: (k, v) => update((d) => ({ ...d, openq: { ...d.openq, [k]: v } })),
      setFocus: (k, v) => update((d) => ({ ...d, focus: { ...d.focus, [k]: v } })),
      setShutdown: (i, v) =>
        update((d) => {
          const s = Array.from({ length: SHUTDOWN_COUNT }, (_, j) => !!d.shutdown[j]);
          const wasComplete = s.every(Boolean);
          s[i] = v;
          const sessionEnded = !wasComplete && s.every(Boolean);
          return {
            ...d,
            shutdown: s,
            sessions: (d.sessions || 0) + (sessionEnded ? 1 : 0),
          };
        }),
      resetShutdown: () =>
        update((d) => ({ ...d, shutdown: Array(SHUTDOWN_COUNT).fill(false) })),
      addParking: (t) =>
        t.trim() ? update((d) => ({ ...d, parkinglot: [...d.parkinglot, t.trim()] })) : undefined,
      removeParking: (i) =>
        update((d) => ({ ...d, parkinglot: d.parkinglot.filter((_, j) => j !== i) })),
      setFleetPurchase: (id, bought) => update(d => logPurchase(d, id, bought)),
      reviseFleet: (original, task) => update(d => reviseOrder(d, original, task)),
      queueFleet: (tasks, completed, appendTo) => {
        const batch = appendTo ?? newTaskId(), added = Date.now();
        const orders = tasks.map(({ title, note, before, after }) => ({
          id: newTaskId(), t: title, note, done: false, added,
          fleet: { batch, ...(before && { before }), after },
        }));
        update(d => {
          if (!orders.length || d.quests.some(q => q.fleet && q.fleet.batch!==appendTo)) return d;
          if (appendTo && !d.quests.some(q=>q.fleet?.batch===appendTo)) return d;
          const taken=new Set(d.quests.flatMap(q=>q.fleet ? [q.fleet.after.name.toLowerCase()] : []));
          for (const {fleet} of orders) {
            const name=fleet.after.name.toLowerCase();
            if (taken.has(name) || (appendTo && !recordOrder(d,fleet,true))) return d;
            taken.add(name);
          }
          // The first tick saves the remaining list and records this hull atomically.
          const first = completed == null ? undefined : orders[completed];
          const next = first ? recordOrder(d, first.fleet, true) : d;
          if (!next) return d;
          const quests = d.quests.slice();
          const sess = d.sessions || 0;
          quests.splice(openEnd(quests), 0, ...orders.filter(q=>q!==first).map(q => ({ ...q, sess })));
          if (first) quests.push({...first, sess, done:true});
          return { ...next, quests };
        });
      },
      closeFleet: (batch, undo) => update(d => {
        const next = undo ? undoFleet(d, batch) : d;
        if (!next) return d;
        const removed = new Set(d.quests.filter(q => q.fleet?.batch === batch && (undo || !q.done)));
        let quests = d.quests.filter(q => !removed.has(q)).map(q => {
          if (q.fleet?.batch !== batch) return q;
          const copy = { ...q };
          delete copy.fleet;
          return copy;
        });
        for (const q of removed) quests = freeBlockedBy(quests, q);
        return { ...next, quests };
      }),
      addQuest: (t, note) => {
        if (!t.trim()) return;
        // Minted here, outside the updater — a typed task has its id at once.
        const id = newTaskId();
        update((d) => {
          // The end of the OPEN list, not the end of the array (build
          // 160) — past the completed ones, later tasks slot in above it.
          const quests = d.quests.slice();
          quests.splice(openEnd(quests), 0, {
            t: t.trim(),
            done: false,
            added: Date.now(),
            sess: d.sessions || 0,
            ...(note ? { note } : {}),
            id,
          });
          return { ...d, quests };
        });
      },
      toggleQuest: (i, done, built) =>
        update((d) => {
          if (i < 0 || i >= d.quests.length) return d;
          const target = d.quests[i];
          // A recalculation between render and click can reorder the list.
          if (data.quests[i]?.id !== target.id || data.quests[i]?.t !== target.t) {
            queueMicrotask(() => warn("The task list changed. Check the current task before ticking it again."));
            return d;
          }
          const updated = done ? completeConstruction(d, target, game, built) : unbuy(d, target);
          if (done && !target.done && !target.fleet && !recordedBuild(d, updated, target, built)) {
            queueMicrotask(() => warn("Could not verify the inventory change for " + target.t + ". The task was left open. Check the island count."));
            return d;
          }
          // Build 198: fewer built than the task asked for is not a finished
          // task. Record them and leave it open — the update wrapper rewords
          // it to what is still owed ("build 4×" → "build 3×").
          const asked = Number(/build (\d+)× /i.exec(d.quests[i].t)?.[1]);
          if (done && built !== undefined && d.quests[i].note === BUILD_TASK_NOTE && built < asked)
            return updated;
          // Keep the array partitioned open → waiting → done: ticking sinks the
          // quest to the bottom (out of the way, completions read in order),
          // unticking re-surfaces it at the end of the open list, above the
          // waiting block. Ticking also clears the block — it can't still be
          // waiting on bricks once it's built.
          let quests = d.quests.slice();
          const [q] = quests.splice(i, 1);
          const at = done ? quests.length : openEnd(quests);
          const next = { ...q, done };
          if (done) {
            delete next.w;
            delete next.wn;
            delete next.wb;
            delete next.wq;
            delete next.wt;
            delete next.wr;
          }
          quests.splice(at, 0, next);
          // Anything queued behind this task frees itself the moment it's done.
          if (done) quests = freeBlockedBy(quests, q);
          if (q.fleet) {
            // Tasks and the cargo planner can tick the same instructions.
            // Enforce the replacement order there as well as in the optimiser.
            const group=d.quests.filter(item=>item.fleet?.batch===q.fleet!.batch);
            if (done && q.fleet.after.doing==="Idle" && q.t.startsWith("Release ") &&
                group.some(item=>!item.done && item.fleet!.after.doing!=="Idle")) {
              queueMicrotask(()=>warn("Assign the replacement ships before releasing any ships."));
              return d;
            }
            if (!done && q.fleet.after.doing!=="Idle" && group.some(item=>item.done &&
                item.fleet!.after.doing==="Idle" && item.t.startsWith("Release "))) {
              queueMicrotask(()=>warn("Undo the releases before undoing the replacement."));
              return d;
            }
            const recorded = recordOrder(d, q.fleet, done);
            return recorded ? { ...recorded, quests } : d;
          }
          // Build 158: ticking a "reach N" task sets the headcount to N.
          // Build 159: ticking "move the residents out" clears them.
          return done ? leftIsland(reachedGrowth({ ...updated, quests }, game, q), game, q) : { ...updated, quests };
        }),
      // Park a quest you can't do yet (build 60). Waiting sinks it to the
      // bottom of the waiting block — below everything actionable, above the
      // completed ones — and unblocking puts it back on top, because the thing
      // you were just unblocked on is the thing to go and do.
      setQuestWaiting: (i, w) =>
        update((d) => {
          if (i < 0 || i >= d.quests.length || d.quests[i].done) return d;
          const blockers = d.quests[i].wb;
          if (!w && blockers?.length) {
            const members = recipeGroup(d, game, i);
            const ready: QuestItem[] = [], rest: QuestItem[] = [];
            d.quests.forEach((q, j) => {
              if (j === i || (members.has(j) && q.w && !q.wn && !q.wt && !q.wq?.length &&
                  q.wb?.length && q.wb.every(id => blockers.includes(id)))) {
                const next = clearWait(q, "deps");
                delete next.wr;
                ready.push(next);
              } else rest.push(q);
            });
            return { ...d, quests: [...ready, ...rest] };
          }
          const quests = d.quests.slice();
          const [q] = quests.splice(i, 1);
          const next = { ...q };
          delete next.wr;
          if (w) next.w = true;
          else {
            // Unblocking by hand answers the timer too — you're doing it now.
            delete next.w;
            delete next.wn;
            delete next.wb;
            delete next.wq;
            delete next.wt;
          }
          quests.splice(w ? firstIndexOf(quests, (x) => x.done) : 0, 0, next);
          return { ...d, quests };
        }),
      // One box, two meanings: name another task in the list and this one waits
      // on it (and frees itself when that one is ticked); anything else is just
      // a note about what you're short of. The task is NAMED by its text in the
      // box and LINKED by its id — see QuestItem.wb.
      setQuestWaitNote: (i, wn) => {
        // For a blocker with no id yet (minted outside the updater).
        const spare = newTaskId();
        update((d) => {
          if (i < 0 || i >= d.quests.length) return d;
          const quests = d.quests.slice();
          const next = { ...quests[i] };
          const s = wn.trim();
          const bj = s ? quests.findIndex((x, j) => j !== i && !x.done && qkey(x.t) === qkey(s)) : -1;
          if (bj >= 0 && !quests[bj].id) quests[bj] = { ...quests[bj], id: spare };
          const blocker = bj >= 0 ? quests[bj] : undefined;
          delete next.wn;
          // Naming a task adds it to the blockers rather than replacing them —
          // several things can stand in the way at once (build 70). Clearing the
          // box only clears the note; blockers have their own ✕ on each chip.
          if (blocker) {
            const on = blockersOf(next);
            if (!on.includes(blocker.id!)) next.wb = [...on, blocker.id!];
          } else if (s) next.wn = s;
          // Saying what you're short of parks the task, so the answer can be
          // given from the open list rather than only after demoting it there
          // (build 73) — same rule as adding a blocker. Clearing the box just
          // clears the note: a parked row stays parked, ⤒ is right there.
          if (!s || next.done || quests[i].w) {
            quests[i] = next;
            return { ...d, quests };
          }
          delete next.wr;
          next.w = true;
          quests.splice(i, 1);
          quests.splice(firstIndexOf(quests, (x) => x.done), 0, next);
          return { ...d, quests };
        });
      },
      // Rewording a task touches that task alone (M14 stage 2b): whatever is
      // queued behind it waits on its ID, and the app finds its own tasks by
      // their key. Still refused when another open task already has the new
      // wording — the "wait for" box names a task by its text, and two with
      // one name can't be told apart there. Moving one of the app's tasks to
      // another island takes its key off: it is no longer that island's task.
      renameQuest: (i, t) =>
        update((d) => {
          const s = t.trim();
          const cur = d.quests[i];
          if (!cur || !s || s === cur.t) return d;
          if (d.quests.some((x, j) => j !== i && !x.done && qkey(x.t) === qkey(s))) return d;
          const tag = (x: string) => taskIsle(d, { t: x });
          const next = { ...cur, t: s };
          if (cur.k && tag(cur.t) !== tag(s)) delete next.k;
          return { ...d, quests: d.quests.map((x, j) => (j === i ? next : x)) };
        }),
      // Link/unlink one blocker directly (build 70) — what the ⛓ picker and the
      // ✕ on each chip call. Adding one to a task that is still open parks it:
      // something has to happen first, so it isn't actionable now. The picker
      // names the blocker by its text; the link is stored as its id.
      addQuestBlocker: (i, blocker, create = false) => {
        // For a blocker made here, or one with no id yet (minted outside the
        // updater).
        const spare = newTaskId();
        update((d) => {
          const cur = d.quests[i];
          if (!cur || cur.done || !blocker.trim()) return d;
          const key = qkey(blocker);
          const existing = d.quests.find(q => !q.done && qkey(q.t) === key);
          if (existing && !availableBlockers(d.quests, i).includes(existing.t)) return d;
          if (!existing && !create) return d;
          const text = existing?.t ?? blocker.trim();
          const bid = existing?.id ?? spare;
          const next = { ...cur, w: true, wb: [...blockersOf(cur), bid] };
          delete next.wr;
          const quests = d.quests.map(q => (q === existing && !q.id ? { ...q, id: bid } : q));
          if (cur.w) quests[i] = next;
          else {
            quests.splice(i, 1);
            quests.splice(firstIndexOf(quests, x => x.done), 0, next);
          }
          // Create and link in one edit so moving the waiting row cannot
          // accidentally attach the prerequisite to a different task.
          if (!existing) {
            const at = cur.w ? firstIndexOf(quests, q => !!q.w || q.done) : i;
            quests.splice(at, 0, { t: text, done: false, added: Date.now(), sess: d.sessions || 0, id: bid });
          }
          return { ...d, quests };
        });
      },
      // Unlinking by hand leaves the task parked even if that was its last
      // blocker: the row shouldn't jump out from under the tap, and ⤒ is right
      // there. Only a blocker being TICKED OFF promotes it automatically.
      removeQuestBlocker: (i, blocker) =>
        update((d) => {
          if (i < 0 || i >= d.quests.length) return d;
          const cur = d.quests[i];
          // `blocker` is the blocking task's id.
          const on = blockersOf(cur);
          if (!on.includes(blocker)) return d;
          const group = recipeGroup(d, game, i);
          const quests = d.quests.map((q, j) => group.has(j) && q.wb?.includes(blocker)
            ? withBlockers(q, q.wb.filter(b => b !== blocker), pendingBlockers(q)) : q);
          return { ...d, quests };
        }),
      // Waiting on time itself (build 68) — a ship crossing, a build finishing.
      // Setting a timer on a task still in the open list parks it, since a timer
      // IS a wait; one already parked keeps its place, so the row doesn't jump
      // out from under the tap. Cancelling leaves it parked: there may well be a
      // note or a blocker on it too.
      setQuestTimer: (i, minutes) =>
        update((d) => {
          if (i < 0 || i >= d.quests.length || d.quests[i].done) return d;
          const quests = d.quests.slice();
          const cur = quests[i];
          const next = { ...cur };
          delete next.wr;
          if (minutes && minutes > 0) next.wt = Date.now() + Math.round(minutes * 60000);
          else delete next.wt;
          if (!next.wt || cur.w) {
            quests[i] = next;
            return { ...d, quests };
          }
          next.w = true;
          quests.splice(i, 1);
          quests.splice(firstIndexOf(quests, (x) => x.done), 0, next);
          return { ...d, quests };
        }),
      clearQuestRang: (i) =>
        update((d) => {
          if (i < 0 || i >= d.quests.length || !d.quests[i].wr) return d;
          const quests = d.quests.slice();
          const next = { ...quests[i] };
          delete next.wr;
          quests[i] = next;
          return { ...d, quests };
        }),
      // Deleting a task frees whatever was queued behind it — better than
      // leaving those waiting on something that is no longer in the list.
      removeQuest: (i) =>
        update((d) => {
          if (i < 0 || i >= d.quests.length) return d;
          const gone = d.quests[i];
          return {
            ...d,
            quests: freeBlockedBy(
              d.quests.filter((_, j) => j !== i),
              gone
            ),
          };
        }),
      skipQuest: (i) =>
        update((d) => {
          const q = d.quests[i];
          const sk = q && skipTarget(d, game, q);
          if (!sk) return d;
          const s = d.islandSetups?.[sk.island];
          const off = [...new Set([...(s?.growth?.off || []), sk.name])];
          return {
            ...d,
            // The rest of a skipped chain is withdrawn by the build-task pass.
            quests: freeBlockedBy(d.quests.filter((_, j) => j !== i), q),
            islandSetups: { ...d.islandSetups, [sk.island]: { ...s, growth: { ...s?.growth, off } } },
          };
        }),
      swapQuests: (i, j, visible) =>
        update((d) => {
          if (i < 0 || j < 0 || i >= d.quests.length || j >= d.quests.length || i === j)
            return d;
          const batch = moveRecipe(d, game, i, j, visible ?? d.quests.flatMap((q, k) => q.done || q.w ? [] : [k]));
          if (batch) return { ...d, quests: batch };
          const quests = d.quests.slice();
          [quests[i], quests[j]] = [quests[j], quests[i]];
          return { ...d, quests };
        }),
      chainUnlock: island => update(d => queueUnlock(d, game, island, newTaskId)),
      chainQuests: ids => update(d => ({ ...d, quests: chainTasks(d.quests, ids) })),
      moveQuestAfter: (from, to) =>
        update(d => ({ ...d, quests: deferChain(d, game, from, to) })),
      // Clearing the completed fold. With an island named, only that island's
      // are dropped (build 78) — the button sits under a filtered list, and
      // "clear" there has to mean what you can see. Island tags are an
      // "Island: …" prefix on the text, the same handle questIsland reads.
      clearDoneQuests: (island) =>
        update((d) => {
          const p = island?.trim().toLowerCase();
          return {
            ...d,
            quests: d.quests.filter(
              (q) =>
                !q.done ||
                (!!p && (/^([^:]+):/.exec(q.t)?.[1] ?? "").trim().toLowerCase() !== p)
            ),
          };
        }),
      clearAutoQuests: (island) =>
        update((d) => {
          const p = island?.trim().toLowerCase();
          const mine = (q: QuestItem) =>
            isAutoTask(q) && (!p || (/^([^:]+):/.exec(q.t)?.[1] ?? "").trim().toLowerCase() === p);
          const gone = d.quests.filter(mine);
          if (!gone.length) return d;
          // Anything parked behind one of them is freed, as for a single ✕.
          let quests = d.quests.filter((q) => !mine(q));
          for (const g of gone) quests = freeBlockedBy(quests, g);
          return { ...d, quests };
        }),
      addIsland: (name, seed, region, purpose, roles) => {
        const n = name.trim();
        if (!n) return;
        const id = newIslandId();
        update((d) => {
          if ((d.islands || []).some((x) => x.toLowerCase() === n.toLowerCase())) return d;
          const next = {
            ...d,
            islands: [...(d.islands || []), n],
            islandSetups: { ...d.islandSetups, [n]: { ...d.islandSetups?.[n], ...(purpose && { purpose }), ...(roles?.length && { responsibilities: roles }), id } },
          };
          // Starter tasks for the island's region, unticked — they show as
          // red gaps until built, then stay as inventory.
          if (seed?.length)
            next.islandChecks = {
              ...(d.islandChecks || {}),
              [n]: seed.map((t) => ({ t, done: false })),
            };
          if (region)
            next.islandRegions = { ...(d.islandRegions || {}), [n]: region };
          // (Its first "reach …" task is written by seedGrowth, below.)
          return next;
        });
      },
      applyEmpireSetup: (before,draft) => update(d => {
        if (game!=="anno1800" || JSON.stringify(empireLocations(d))!==JSON.stringify(before)) return d;
        return applyEmpire(d,draft);
      }),
      applyRegionalPlan: (before, draft) => update(d => {
        if (game !== "anno1800" || before.group !== draft.group) return d;
        const current = regionalPlans(d).find(p => p.group === draft.group);
        if (!current || JSON.stringify(current) !== JSON.stringify(before)) return d;
        if (draft.capital && (!draft.group || !current.members.some(m => m.id === draft.capital))) return d;
        const next = { ...d, islandSetups: { ...d.islandSetups } };
        for (const { id, name, hold } of current.members) {
          const member = draft.members.find(m => m.id === id);
          if (!id || !member) return d;
          const old = d.islandSetups[name];
          const resume = islandPaused(old) && !member.paused;
          next.islandSetups[name] = parseSetups({ [name]: {
            ...old, ...(resume && pausePatch(old, false)), hold: member.hold, responsibilities: member.responsibilities,
            capitalFor: draft.capital === id ? draft.group : undefined,
          } })[name];
          if ((resume || hold) && !member.hold)
            next.quests = syncGrowth(next.quests, next, game, name, !old.hidePop);
        }
        return next;
      }),
      setDistribution: (hub, extras, enabled = true, limited) => update(d => {
        const previous = d.islandSetups[configuredHub(d) ?? ""]?.distribution;
        const selective = limited ?? previous?.selective;
        if (game !== "anno1800" || (hub && !d.islands.includes(hub))) return d;
        const islandSetups = { ...d.islandSetups };
        for (const name of d.islands) {
          if (islandSetups[name]?.distribution == null && name !== hub) continue;
          islandSetups[name] = { ...islandSetups[name] };
          if (name === hub) islandSetups[name].distribution = { ...(previous?.hubs && {hubs:previous.hubs}), enabled, extras: [...new Set(extras)], ...(selective && { selective: true }) };
          else delete islandSetups[name].distribution;
        }
        return { ...d, islandSetups };
      }),
      setIslandSetup: (island, patch) => update(d => {
        const old = d.islandSetups?.[island];
        let changes = patch;
        // Editing an absolute house count re-enables the whole-tier estimate.
        if (old?.estimatedPop && ("houses" in patch || "quarters" in patch)) {
          const estimatedPop = { ...old.estimatedPop };
          for (const tier of Object.keys(estimatedPop)) {
            if (("houses" in patch && patch.houses?.[tier] !== old.houses?.[tier]) ||
                ("quarters" in patch && patch.quarters?.[tier] !== old.quarters?.[tier])) delete estimatedPop[tier];
          }
          changes = { ...patch, estimatedPop };
        }
        const next = {
          ...d,
          islandSetups: { ...d.islandSetups, ...parseSetups({ [island]: { ...old, ...changes } }) },
        };
        // Build 159: becoming (or ceasing to be) a no-housing island swaps the
        // "reach …" task for "move the residents out", or back.
        if (d.islandSetups?.[island]?.role !== next.islandSetups[island]?.role)
          return syncLeave(next, game, island, true);
        // Build 163: a new cap moves (or retires) the standing "reach …" task.
        // Build 165: so does pausing — the task goes, and comes back on resume.
        if (d.islandSetups?.[island]?.growth?.cap !== next.islandSetups[island]?.growth?.cap ||
            old?.growth?.capCount !== next.islandSetups[island]?.growth?.capCount ||
            islandPaused(d.islandSetups?.[island]) !== islandPaused(next.islandSetups[island]))
          return { ...next, quests: syncGrowth(next.quests || [], next, game, island, true) };
        return next;
      }),
      setIslandRegion: (island, region) =>
        update((d) => {
          const islandRegions = { ...(d.islandRegions || {}) };
          if (region) islandRegions[island] = region;
          else delete islandRegions[island];
          if (region && region!=="ow") d={...d,islandSetups:detachSite(d.islandSetups,island)};
          const old = d.islandSetups[island];
          if (old?.capitalFor && old.capitalFor !== planningRegion(region ?? ""))
            return { ...d, islandRegions, islandSetups: { ...d.islandSetups, [island]: { ...old, capitalFor: undefined } } };
          return { ...d, islandRegions };
        }),
      unlinkChart: name => update(d=>({...d,islandSetups:detachSite(d.islandSetups,name)})),
      renameIsland: (old,name) => update(d=>renameMappedIsland(d,old,name.trim())),
      removeIsland: (name) =>
        update((d) => {
          const n = name.trim().toLowerCase();
          const islandChecks = { ...(d.islandChecks || {}) };
          for (const k of Object.keys(islandChecks))
            if (k.toLowerCase() === n) delete islandChecks[k];
          const islandPlans = { ...(d.islandPlans || {}) };
          for (const k of Object.keys(islandPlans))
            if (k.toLowerCase() === n) delete islandPlans[k];
          const islandRegions = { ...(d.islandRegions || {}) };
          for (const k of Object.keys(islandRegions))
            if (k.toLowerCase() === n) delete islandRegions[k];
          const islandCulture = { ...(d.islandCulture || {}) };
          for (const k of Object.keys(islandCulture))
            if (k.toLowerCase() === n) delete islandCulture[k];
          const islandItems = { ...(d.islandItems || {}) };
          for (const k of Object.keys(islandItems))
            if (k.toLowerCase() === n) delete islandItems[k];
          const islandPop = { ...(d.islandPop || {}) };
          for (const k of Object.keys(islandPop))
            if (k.toLowerCase() === n) delete islandPop[k];
          const supply = { ...d.popCfg?.supply };
          for (const k of Object.keys(supply))
            if (k.toLowerCase() === n) delete supply[k];
          const islandSetups = { ...detachSite(d.islandSetups,d.islands.find(i=>i.toLowerCase()===n) ?? name) };
          for (const [k,setup] of Object.entries(islandSetups)) {
            if (k.toLowerCase() === n) delete islandSetups[k];
            else if (setup.traderStops) {
              const traderStops = setup.traderStops.filter(s=>![...(s.via ?? []),s.to].some(port=>port.toLowerCase()===n));
              if (traderStops.length !== setup.traderStops.length) islandSetups[k] = { ...setup, traderStops };
            }
          }
          for (const [k,setup] of Object.entries(islandSetups)) {
            if (setup.buildOn && Object.values(setup.buildOn).some(site=>site.toLowerCase()===n))
              islandSetups[k] = {...setup, buildOn:Object.fromEntries(Object.entries(setup.buildOn).filter(([,site])=>site.toLowerCase()!==n))};
            const rule=setup.distribution;
            if (!rule?.hubs || !Object.values(rule.hubs).some(port=>port.toLowerCase()===n)) continue;
            const hubs=Object.fromEntries(Object.entries(rule.hubs).filter(([,port])=>port.toLowerCase()!==n));
            islandSetups[k]={...islandSetups[k],distribution:{...rule,hubs}};
          }
          const islandTrade = { ...(d.islandTrade || {}) };
          for (const k of Object.keys(islandTrade))
            if (k.toLowerCase() === n) delete islandTrade[k];
          return {
            ...d,
            islands: (d.islands || []).filter((x) => x.toLowerCase() !== n),
            islandChecks,
            islandPlans,
            islandRegions,
            islandCulture,
            islandItems,
            islandPop,
            popCfg: parsePopCfg({ ...d.popCfg, supply }),
            islandTrade,
            islandSetups,
            // Links to or from a removed island go with it.
            islandLinks: (d.islandLinks || []).filter(
              (l) => l.from.toLowerCase() !== n && l.to.toLowerCase() !== n
            ),
          };
        }),
      addIslandCheck: (island, t, n = 1) => {
        const item = t.trim();
        // The quick-add's ×N lands here; a plain add stays a bump of one.
        const by = Math.max(1, Math.floor(n) || 1);
        if (!item) return;
        update((d) => {
          const cur = (d.islandChecks || {})[island] || [];
          const at = cur.findIndex((c) => c.t.toLowerCase() === item.toLowerCase());
          // Re-adding an existing item bumps its count ("Sheep Farm ×2").
          const next =
            at >= 0
              ? cur.map((c, j) =>
                  j === at ? { ...c, done: true, n: (c.n || 1) + by, productivity: resizedProductivity(c, (c.n || 1) + by, d.islandItems?.[island]?.tu) } : c
                )
              : [...cur, { t: item, done: true, productivity: resizedProductivity({ t: item, done: true }, by, d.islandItems?.[island]?.tu), ...(by > 1 ? { n: by } : {}) }];
          return {
            ...d,
            islandChecks: { ...(d.islandChecks || {}), [island]: next },
          };
        });
      },
      toggleIslandCheck: (island, i, v) =>
        update((d) => ({
          ...d,
          islandChecks: {
            ...(d.islandChecks || {}),
            [island]: ((d.islandChecks || {})[island] || []).map((c, j) =>
              j === i ? { ...c, done: v } : c
            ),
          },
        })),
      removeIslandCheck: (island, i) =>
        update((d) => ({
          ...d,
          islandChecks: {
            ...(d.islandChecks || {}),
            [island]: ((d.islandChecks || {})[island] || []).filter((_, j) => j !== i),
          },
        })),
      bumpIslandCheck: (island, i, delta) =>
        update((d) => ({
          ...d,
          islandChecks: {
            ...(d.islandChecks || {}),
            [island]: ((d.islandChecks || {})[island] || []).map((c, j) => {
              if (j !== i) return c;
              const n = Math.max(1, (c.n || 1) + delta);
              const s = Math.min(c.s || 0, n); // fewer farms can't keep more silos
              const e = Math.min(c.e || 0, n); // ditto for powered buildings
              const { n: _n, s: _s, e: _e, ...rest } = c;
              return {
                ...rest,
                ...(c.irrigated ? { irrigated: Math.min(n,c.irrigated) } : {}),
                productivity: resizedProductivity(c, n, d.islandItems?.[island]?.tu),
                ...(n > 1 ? { n } : {}),
                ...(s > 0 ? { s } : {}),
                ...(e > 0 ? { e } : {}),
              };
            }),
          },
        })),
      setProductivity: (island, i, productivity) =>
        update(d => {
          const line = d.islandChecks[island][i];
          if (game === "anno1800") {
            const prev = farmSeed(line), next = seedItem(productivity?.specialist);
            if (prev && !next) d = fitSeed(d, island, prev, false);
            if (next && prev !== next) d = fitSeed(d, island, next, true);
          }
          return { ...d, islandChecks: { ...d.islandChecks, [island]: d.islandChecks[island].map((c, j) =>
            i === j ? { ...c, productivity } : c) } };
        }),
      // Only reverse the most recent checklist edit. A later inventory edit
      // or incoming save replaces the array, invalidating the undo.
      undoBuild: (island, after, before) =>
        update(d => d.islandChecks[island] !== after ? d : {
          ...d, islandChecks: { ...d.islandChecks, [island]: before },
        }),
      // Construction counts are absolute. A seeded, unticked ×4 starts at zero.
      recordBuilt: (island, building, count, newSilos) =>
        update(d => recordConstruction(d, island, building, count, newSilos)),
      setIrrigated: (island, i, count) =>
        update(d => ({
          ...d,
          islandChecks: { ...d.islandChecks, [island]: d.islandChecks[island].map((c,j) => {
            if (j !== i || !irrigationCapable(c.t,game)) return c;
            const irrigated = Math.min(c.n || 1,Math.floor(count));
            const { irrigated: _old, ...rest } = c;
            return irrigated > 0 ? { ...rest, irrigated } : rest;
          }) },
        })),
      setIslandSilo: (island, i, count) =>
        update((d) => ({
          ...d,
          islandChecks: {
            ...(d.islandChecks || {}),
            [island]: ((d.islandChecks || {})[island] || []).map((c, j) => {
              if (j !== i) return c;
              const s = Math.max(0, Math.min(Math.floor(count), c.n || 1));
              const { s: _s, ...rest } = c;
              return s > 0 ? { ...rest, s } : rest;
            }),
          },
        })),
      setIslandElec: (island, i, count) =>
        update((d) => ({
          ...d,
          islandChecks: {
            ...(d.islandChecks || {}),
            [island]: ((d.islandChecks || {})[island] || []).map((c, j) => {
              if (j !== i) return c;
              const e = Math.max(0, Math.min(Math.floor(count), c.n || 1));
              const { e: _e, ...rest } = c;
              return e > 0 ? { ...rest, e } : rest;
            }),
          },
        })),
      // Append buildings the island doesn't list yet as UNTICKED items — red
      // gaps to build, same pattern as the region starter kits (M7b: seeding
      // an island from its linked plan).
      setIslandOff: (island, i, off) =>
        update((d) => ({
          ...d,
          islandChecks: {
            ...(d.islandChecks || {}),
            [island]: ((d.islandChecks || {})[island] || []).map((c, j) => {
              if (j !== i) return c;
              const { off: _o, ...rest } = c;
              return off ? { ...rest, off: true } : rest;
            }),
          },
        })),
      seedIslandChecks: (island, seed) =>
        update((d) => {
          const cur = (d.islandChecks || {})[island] || [];
          const have = new Set(cur.map((c) => c.t.trim().toLowerCase()));
          const add = seed
            .filter((x) => x.t.trim() && !have.has(x.t.trim().toLowerCase()))
            .map((x) => ({
              t: x.t.trim(),
              done: false,
              ...(x.n > 1 ? { n: Math.floor(x.n) } : {}),
            }));
          if (!add.length) return d;
          return {
            ...d,
            islandChecks: { ...(d.islandChecks || {}), [island]: [...cur, ...add] },
          };
        }),
      setIslandPlan: (island, plan) =>
        update((d) => {
          const islandPlans = { ...(d.islandPlans || {}) };
          if (plan) islandPlans[island] = plan;
          else delete islandPlans[island];
          return { ...d, islandPlans };
        }),
      setIslandCulture: (island, building, item, on) => {
        const name = item.trim();
        if (!name) return;
        update((d) => {
          const all = { ...(d.islandCulture || {}) };
          const cur = all[island]?.[building] || [];
          const has = cur.some((x) => x.toLowerCase() === name.toLowerCase());
          if (on === has) return d;
          const next = on
            ? [...cur, name]
            : cur.filter((x) => x.toLowerCase() !== name.toLowerCase());
          const byB = { ...(all[island] || {}) };
          // Empty lists are dropped rather than stored, so an island that owns
          // nothing leaves no key behind in the synced blob.
          if (next.length) byB[building] = next;
          else delete byB[building];
          if (Object.keys(byB).length) all[island] = byB;
          else delete all[island];
          return { ...d, islandCulture: all };
        });
      },
      clearIslandCulture: (island, building) =>
        update((d) => {
          const all = { ...(d.islandCulture || {}) };
          if (!all[island]?.[building]) return d;
          const byB = { ...all[island] };
          delete byB[building];
          if (Object.keys(byB).length) all[island] = byB;
          else delete all[island];
          return { ...d, islandCulture: all };
        }),
      // Same shape and rules as the culture pair above, on the item sockets.
      setIslandItem: (island, socket, item, on) => {
        const name = item.trim();
        if (!name) return;
        update((d) => {
          const all = { ...(d.islandItems || {}) };
          const seed = game === "anno1800" && socket === "tu" && seedItem(name);
          if (seed) return fitSeed(d, island, seed, on);
          const cur = all[island]?.[socket] || [];
          const has = cur.some((x) => x.toLowerCase() === name.toLowerCase());
          if (on === has) return d;
          const next = on
            ? [...cur, name]
            : cur.filter((x) => x.toLowerCase() !== name.toLowerCase());
          const byS = { ...(all[island] || {}) };
          if (next.length) byS[socket] = next;
          else delete byS[socket];
          if (Object.keys(byS).length) all[island] = byS;
          else delete all[island];
          return { ...d, islandItems: all };
        });
      },
      verifyBuilding: (island, name, count) => {
        const date = new Date().toISOString();
        update(d => verifyCount(d, island, name, count, date));
      },
      clearIslandItems: (island, socket) =>
        update((d) => {
          if (game === "anno1800" && socket === "tu") {
            for (const item of d.islandItems?.[island]?.tu || []) {
              const seed = seedItem(item);
              if (seed) d = fitSeed(d, island, seed, false);
            }
          }
          const all = { ...(d.islandItems || {}) };
          if (!all[island]?.[socket]) return d;
          const byS = { ...all[island] };
          delete byS[socket];
          if (Object.keys(byS).length) all[island] = byS;
          else delete all[island];
          return { ...d, islandItems: all };
        }),
      // Same empties-leave-no-key rules as the culture/items pairs above.
      addHouses: (island, tier, count, starting, average) => update(d => {
        const addition = houseAddition(d, game, island, tier, count, starting, average);
        if (!addition || (!addition.increase && starting !== 0 && (game !== "anno1800" || addition.previous !== 0))) return d;
        // Apply both sides of the upgrade in one edit, before pricing tasks.
        d = addition.state;
        const setup = d.islandSetups[island];
        const housed = { ...d, islandSetups: { ...d.islandSetups, [island]: { ...setup,
          houses: { ...setup?.houses, [tier]: addition.total },
          estimatedPop: { ...setup?.estimatedPop, [tier]: addition.residents } } } };
        const islandPop = { ...d.islandPop, [island]: { ...d.islandPop[island], [tier]: addition.residents } };
        return syncLeave(advancePopulation(housed, { ...housed, islandPop }, game, island, tier, addition.residents), game, island);
      }),
      setIslandPop: (island, tid, count) =>
        update((d) => {
          const all = { ...(d.islandPop || {}) };
          const n = Math.max(0, Math.floor(count) || 0);
          const byT = { ...(all[island] || {}) };
          const setup = d.islandSetups[island];
          if (setup?.estimatedPop?.[tid]) {
            const estimatedPop = { ...setup.estimatedPop };
            delete estimatedPop[tid];
            d = { ...d, islandSetups:{ ...d.islandSetups, [island]:{ ...setup, estimatedPop } } };
          }
          if ((byT[tid] || 0) === n) return d;
          if (n > 0) byT[tid] = n;
          else delete byT[tid];
          if (Object.keys(byT).length) all[island] = byT;
          else delete all[island];
          return syncLeave(advancePopulation(d, { ...d, islandPop: all }, game, island, tid, n), game, island);
        }),
      addMaintenance: (island,good) => update(d=>{
        const gap=game==="anno1800" && maintenanceNeeds(d,island).find(g=>g.good===good);
        return gap ? applyTaskPlan(d,gap.plan,game) : d;
      }),
      catchUp: (island) => update((d) => applyTaskPlan(d, catchUpPlan(d, game, island))),
      setGoodsPlan: (name, patch) => update(d => ({
        ...d, goodsPlans: parseGoodsPlans({...d.goodsPlans, [name]: {...d.goodsPlans?.[name], ...patch}}),
      })),
      setWorkforceBonus: value => update(d => ({ ...d, workforceBonus: parseWorkforceBonus(value) })),
      setResourceTargets: (values) => update(d => ({ ...d, resourceTargets: parseResourceTargets(values) })),
      setPopCfg: (patch) =>
        update((d) => ({
          ...d,
          popCfg: parsePopCfg({ ...(d.popCfg || DEFAULT_POP_CFG), ...patch }),
        })),
      addShip: (name, type, route) => {
        if (!name.trim() && !type?.trim()) return;
        update((d) => {
          const ships = d.ships || [];
          const n = name.trim() || nextShipLabel(ships,type ?? "");
          // You'd never own two ships of the same name, and a duplicate row is
          // worse than a refused tap — the fleet is read by name.
          if (ships.some((s) => s.name.toLowerCase() === n.toLowerCase())) return d;
          const t = (type || "").trim();
          return { ...d, ships: [...ships, { name: n, ...(t ? { type: t } : {}), ...route }] };
        });
      },
      setShip: (i, patch) =>
        update((d) => {
          const ships = d.ships || [];
          if (i < 0 || i >= ships.length) return d;
          const next = { ...ships[i] };
          for (const key of ["name", "type", "doing", "at", "from", "to"] as const) {
            if (!(key in patch)) continue;
            const v = String(patch[key] ?? "").trim();
            // A blanked name would leave an unidentifiable row, so it stands.
            if (key === "name") {
              if (v && !ships.some((s,j)=>j!==i && s.name.toLowerCase()===v.toLowerCase())) next.name = v;
            } else if (v) next[key] = v;
            else delete next[key];
          }
          // A manually edited route supersedes the last imported itinerary.
          if (["doing", "from", "to", "cargo"].some(k => k in patch)) {
            delete next.a7sRoute;
            delete next.observed;
          }
          // Cargo is a list, so it takes the same trim-and-dedupe as loading.
          if ("cargo" in patch) {
            const c = parseCargo(patch.cargo);
            if (c.length) next.cargo = c;
            else delete next.cargo;
          }
          if (next.from!==ships[i].from || next.to!==ships[i].to || next.doing!==ships[i].doing ||
              JSON.stringify(next.cargo)!==JSON.stringify(ships[i].cargo) || patch.via?.length) delete next.collection;
          if (patch.collection) next.collection = patch.collection;
          // Socketed items likewise — but never comma-split (names have them).
          if ("items" in patch) {
            const it = parseBlockers(patch.items);
            if (it.length) next.items = it;
            else delete next.items;
          }
          if (next.from !== ships[i].from || next.to !== ships[i].to ||
              next.doing !== ships[i].doing || !next.cargo?.length) delete next.returnCargo;
          if (patch.returnCargo && next.from && next.to && next.cargo?.length) {
            const back = parseCargo(patch.returnCargo);
            if (back.length) next.returnCargo = back;
            else delete next.returnCargo;
          }
          if (next.from!==ships[i].from || next.to!==ships[i].to || next.cargo?.length!==1) {
            if (next.via?.length) { delete next.rt; delete next.laps; }
            delete next.via;
          }
          if ("via" in patch) {
            if (patch.via?.length) next.via=patch.via;
            else delete next.via;
          }
          // The lap time (build 135): a number, or gone. Clearing it is how you
          // say "I timed this and now the route has changed" — the run goes
          // back to being untimed rather than keeping a stale figure.
          if ("rt" in patch) {
            delete next.laps;
            const v = Number(patch.rt);
            if (Number.isFinite(v) && v > 0) {
              next.rt = v;
              if (patch.laps?.length && patch.laps.every(x=>Number.isFinite(x) && x>0)) next.laps=patch.laps.slice(-5);
            }
            else delete next.rt;
          }
          return { ...d, ships: updateTimedShip(ships, i, next, patch, d.islandSetups) };
        }),
      removeShip: (i) =>
        update((d) => ({ ...d, ships: (d.ships || []).filter((_, j) => j !== i) })),
      toggleIslandTrade: (island, good) =>
        update((d) => {
          const g = good.trim();
          if (!g) return d;
          // Match the island key that is already stored, whatever its case,
          // so a tick doesn't strand itself under a second spelling.
          const key =
            Object.keys(d.islandTrade || {}).find(
              (k) => k.toLowerCase() === island.trim().toLowerCase()
            ) || island.trim();
          const cur = (d.islandTrade || {})[key] || [];
          const has = cur.some((x) => x.toLowerCase() === g.toLowerCase());
          const next = has
            ? cur.filter((x) => x.toLowerCase() !== g.toLowerCase())
            : [...cur, g];
          const islandTrade = { ...(d.islandTrade || {}) };
          if (next.length) islandTrade[key] = next;
          else delete islandTrade[key];
          return { ...d, islandTrade };
        }),
      makeOn: (good, from, to) =>
        update((d) => {
          if (!good || from.toLowerCase() === to.toLowerCase()) return d;
          // One maker per good per island: a new pick replaces the old one.
          const rest = (d.islandLinks || []).filter((l) =>
            !(l.make && l.good.toLowerCase() === good.toLowerCase() && l.to.toLowerCase() === to.toLowerCase()));
          // Build 206: choosing an island replaces "bought from a trader".
          const cur = d.islandTrade?.[to] || [];
          const kept = cur.filter((g) => g.toLowerCase() !== good.toLowerCase());
          const islandTrade = { ...(d.islandTrade || {}) };
          if (kept.length) islandTrade[to] = kept;
          else delete islandTrade[to];
          // A hub transfers available cargo. Preserve any existing cap and
          // never turn the destination's gap into a factory order there.
          const relay = game === "anno1800" && destination(d,good) === from;
          return { ...d, islandTrade: kept.length === cur.length ? d.islandTrade : islandTrade,
            islandLinks: parseLinks(relay ? [...rest, { good, from, to }] : [{ good, from, to, make: true }, ...rest]) };
        }),
      addIslandLink: (good, from, to, tpm) =>
        update((d) => ({
          ...d,
          // parseLinks dedupes and drops self-links, so adding is just
          // appending and re-parsing.
          islandLinks: parseLinks([...(d.islandLinks || []), { good, from, to, tpm }]),
        })),
      removeIslandLink: (good, from, to) =>
        update((d) => {
          const key = `${good}|${from}|${to}`.toLowerCase();
          return {
            ...d,
            islandLinks: (d.islandLinks || []).filter(
              (l) => `${l.good}|${l.from}|${l.to}`.toLowerCase() !== key
            ),
          };
        }),
      setNotes: (notes) =>
        update((d) => ({
          ...d,
          parkinglot: notes.map((n) => String(n).trim()).filter(Boolean),
        })),
      saveUserRecipe: (r) =>
        update((d) => ({
          ...d,
          // parseRecipes validates and dedupes by building name; putting the
          // new row first makes the upsert (its namesake loses the dedupe).
          userRecipes: parseRecipes([r, ...(d.userRecipes || [])]),
        })),
      removeUserRecipe: (building) =>
        update((d) => {
          const k = building.trim().toLowerCase();
          return {
            ...d,
            userRecipes: (d.userRecipes || []).filter((r) => r.building.toLowerCase() !== k),
          };
        }),
      setIslandLinkCap: (good, from, to, tpm) =>
        update((d) => {
          const key = `${good}|${from}|${to}`.toLowerCase();
          return {
            ...d,
            islandLinks: (d.islandLinks || []).map((l) =>
              `${l.good}|${l.from}|${l.to}`.toLowerCase() !== key
                ? l
                : tpm != null && Number.isFinite(tpm) && tpm >= 0
                  ? { ...l, tpm }
                  : { good: l.good, from: l.from, to: l.to, ...(l.a7sVia ? { a7sVia: l.a7sVia } : {}) }
            ),
          };
        }),
    }),
    [adopt, data, game, gs, push, reconcile, setGame, status, sync, update, updateSaves]
  );

  const auth = useMemo<AuthCtx>(
    () => ({
      status,
      db,
      login: async (password: string) => {
        try {
          const r = await fetch("/api/auth", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ password }),
          });
          if (r.ok) {
            setStatus("authed");
            return true;
          }
        } catch {}
        return false;
      },
      logout: async () => {
        try {
          const r = await fetch("/api/auth", { method: "DELETE" });
          if (!r.ok) return false;
        } catch { return false; }
        canSync.current = false;
        setStatus("anon");
        setSync("local");
        return true;
      },
    }),
    [status, db]
  );

  return (
    <AuthContext.Provider value={auth}>
      {banner}
      <CompanionContext.Provider value={companion}>{!blocked && children}</CompanionContext.Provider>
    </AuthContext.Provider>
  );
}
