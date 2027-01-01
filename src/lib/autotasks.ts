import { constructionImports } from "./localSupply";
import { arrangedImports } from "./arrangedImports";
import { plannedSeeds } from "./seeds";
// Build 144: the to-do list writes itself. Enter an island's residents and
// the ledger knows what they eat and what the island can't make; each "⚠ Short
// — build 2× Bakery" becomes a task tagged with that island. Build the bakery
// (record it on the island) and the task ticks itself — and the bakery now
// wants flour, so "build 1× Flour Mill" appears. That is the loop.
//
// It runs on a user EDIT, comparing the shortfalls just before with the ones
// just after — never on load or sync — so:
//  · a task you delete stays deleted until that shortfall actually changes;
//  · a shortfall that was already there before you touched anything is left
//    alone (no wall of tasks the first time you open the app).
// Only islands with residents entered take part: that is what was asked for,
// and an industry island's gaps are usually another island's job.
import { POP } from "./data";
import { objectives } from "./milestones";
import { projectGrowth } from "./projection";
import { islandPaused } from "./islandSetup";
import { GAME_CONTENT, type Game } from "./games";
import { placedSwaps, swapOptions } from "./items";
import { type GrainUse, SILO_ON, constructionSteps, lineInputs, lineOut, siloRoom } from "./ledger";
import { depositRoom } from "./fertility";
import unlocks from "./unlocks-1800.json";
import { empirePop } from "./lifestyle";
import { GROW_NOTE, LEAVE_NOTE, chosenBuilding, leaveText, missingGrowth, passedUnlocks, reachedNeedLimit } from "./progression";
import type { CompanionData, QuestItem } from "./store";
import { keyParts, nameParts, taskKey, withKey } from "./taskKey";

import { settledLedgers, skipped, madeFor, type Slice } from "./settlement";
export { settledLedgers, madeFor } from "./settlement";
import { productionOrders, productionPlan, pooledConstruction, constructionRows } from "./productionPlan";

/** island → building → how many the ledger says to build. */
export type BuildNeeds = Record<string, Record<string, number>>;

/** What a "build N× X" is FOR (build 163): the good the building makes and
 *  the good at the top of its chain — Pig Farm → Pigs, for Sausages. The task
 *  list shows it, and skipping a task skips that top good. */
export interface BuildWhy {
  pooled?: number;
  grainUses?: GrainUse[];
  newSilos?: number;
  feed?: string;
  shared?: { tier: string; residentUse: number; plannedUse: number; rate: number; homes: number };
  priority?: number; forGoods?: string[]; count: number; good: string; root: string; /** ship-in only: t/min wanted */ tpm?: number;
  /** ship-in only (build 209): it could be made here, but every deposit is taken */
  full?: boolean;
  /** ship-in only: a specialist that would make the building eat something else */
  alt?: { item: string; socket: string; building: string; to: string } }

/** Build 182 — a good the island is short of and CANNOT make (Rum in the Old
 *  World, Cotton Fabric for the Fur Dealer) is a task too: "Island: ship in
 *  Rum". It rides the build-task machinery as a pseudo-building with this
 *  prefix, the way a silo does, so it ticks itself when a trade link, a ship
 *  route or "buy in" covers the good. No amount in the wording — the amount
 *  moves with every house, and the wording is the handle. */
export const SHIP_IN = "Ship in ";

/** island → building → count and what it is for. */
export function buildSteps(d: Slice, game: Game): Record<string, Record<string, BuildWhy>> {
  let slot = stepsCache.get(d);
  if (!slot) stepsCache.set(d, (slot = {}));
  return (slot[game] ??= priceSteps(preparedSlice(d, game), game, d));
}
const stepsCache = new WeakMap<object, Record<string, Record<string, Record<string, BuildWhy>>>>();

// Only accepted, unbuilt factories participate. Never feed the forecast
// back into actual inventory, trade, workforce or resident estimates.
function factories(d: Slice, game: Game) {
  if (game !== "anno1800") return [];
  return (d.quests || []).flatMap(q => {
    const name = !q.done && chosenBuilding(q);
    if (!name || !lineInputs(name, game).length) return [];
    const island = taskIsle(d, q);
    if (!island || d.islandChecks?.[island]?.some(c => c.done && c.t.trim().toLowerCase() === name.toLowerCase())) return [];
    return [{ island, name }];
  });
}

// Project the houses needed to cross the gate, with needs unlocked only
// BEFORE it. The live ledger must never see hypothetical residents.
export function preparedSlice(d: Slice, game: Game): Slice {
  let out = d;
  for (const name of d.islands || []) {
    const id = d.islandSetups?.[name]?.prepare;
    if (!id) continue;
    const goal = objectives(d as CompanionData, game, name)[0];
    if (!goal || id !== goal.id) continue;
    const p = projectGrowth(out as CompanionData, game, name, goal.targets, 100, goal.band);
    if (!p) continue;
    const { future, housing } = p;
    if (game === "anno1800") {
      for (const h of housing) future.islandPop[name][h.id] = Math.max(h.now, h.target - 1);
    }
    out = { ...future, forecastBand: d.forecastBand, prepareBands: game === "anno117"
      ? { ...out.prepareBands, [name]: goal.band } : undefined };
  }
  if (game === "anno1800") {
    const deferred: Record<string, string[]> = {};
    for (const name of out.islands || []) {
      const supply = out.popCfg?.supply?.[name];
      if (supply ? Array.isArray(supply.lifestyle) : !out.popCfg?.lifestyle) continue;
      const setup = out.islandSetups?.[name];
      const tiers = Object.entries(out.islandPop?.[name] || {}).flatMap(([tier, count]) => {
        // Milestones can record just a headcount. Use the same fallback as
        // the housing strip, and always prefer an explicit house count.
        const houses = setup?.houses?.[tier] ?? Math.ceil(count / POP[tier]?.fh);
        return count > 0 && houses === 1 && !setup?.quarters?.[tier] ? [tier] : [];
      });
      if (tiers.length) deferred[name] = tiers;
    }
    if (Object.keys(deferred).length) out = { ...out, deferFirstHouseLifestyle: deferred };
  }
  const planned = factories(d, game);
  if (!planned.length) return out;
  const islandChecks = { ...out.islandChecks };
  for (const { island, name } of planned)
    islandChecks[island] = [...(islandChecks[island] || []), { t: name, done: true }];
  return { ...out, islandChecks };
}

const coalUnlock = unlocks.find(r => r[2] === "Coal Mine")!;

function priceSteps(d: Slice, game: Game, actual: Slice): Record<string, Record<string, BuildWhy>> {
  const out: Record<string, Record<string, BuildWhy>> = {};
  const ledgers = settledLedgers(d, game, true);
  const pool = pooledConstruction(d,game);
  const deliveries = pool ? productionOrders(d,game)?.deliveries ?? [] : [];
  // A planned factory can draw on a route already carrying this good.
  // The allocator has checked link limits. Count each spare tonne only once
  // across destinations, and never credit hypothetical staffing or buildings.
  function coveredByRoute(to: string, good: string, quantity: number) {
    const orders = deliveries.filter(o=>o.to===to && o.good===good);
    return orders.length > 0 && orders.reduce((sum,o)=>sum+o.tpm,0)+1e-9 >= quantity &&
      orders.every(o=>{
        if (o.extra > 0) return false;
        const source = settledLedgers(actual,game)[o.from]?.find(r=>r.name===good);
        const reserved = deliveries.filter(x=>x.from===o.from && x.good===good)
          .reduce((sum,x)=>sum+x.tpm-x.extra,0);
        const sent = source?.exp?.find(e=>e.to===to)?.tpm ?? 0;
        const expected = ledgers[o.from]?.find(r=>r.name===good)?.exp?.find(e=>e.to===to)?.tpm ?? 0;
        return sent > 0 && sent+1e-9 >= expected && (source?.net ?? 0)+1e-9 >= reserved;
      });
  }
  const empire = empirePop(d.islandPop);
  for (const n of d.islands || []) {
    const pop = (d.islandPop || {})[n] || {};
    // Build 186: …or an island asked to make something for another one.
    const makesFor = (d.islandLinks || []).some((l) => l.make && l.from.trim().toLowerCase() === n.trim().toLowerCase());
    const plan = productionPlan(d, game, n);
    if (!Object.values(pop).some((v) => v > 0) && !makesFor && !plan && !(pool && d.islandChecks?.[n]?.some(c => c.done && !c.off))) continue;
    const need: Record<string, BuildWhy> = {};
    const region = GAME_CONTENT[game].regionNum[d.islandRegions?.[n] || ""] || 0;
    // A skipped good is treated like one bought in: nothing is priced for it
    // or for the chain beneath it. (The ledger itself still shows it short —
    // skipping silences the to-do, it doesn't pretend the island is supplied.)
    const room = depositRoom(game, d.islandItems?.[n], d.islandChecks?.[n] || []);
    // Before Coal Mines unlock, use the same kiln fallback as an exhausted deposit.
    const kilnOnly = game === "anno1800" && (empire[coalUnlock[0]] || 0) < Number(coalUnlock[1]);
    const steps = plan?.steps ?? constructionSteps(constructionRows(d,game,n,ledgers[n] || []), game, region, [
      ...(d.islandTrade?.[n] || []),
      ...skipped(d, n),
      ...madeFor(d, n),
    ], siloRoom(d.islandChecks?.[n] || [], game, d.islandRegions?.[n] || "", empire),
      placedSwaps(game, d.islandItems?.[n]), undefined,
      kilnOnly ? { ...room, "coal mine": 0 } : room, constructionImports(d,n,game,ledgers[n] ?? []), plannedSeeds(d,n), pool?.get(n));
    // Build 183: buildings standing or asked for here — a specialist that
    // makes one of them eat something else is the other way out of a "ship in".
    const around = [...(d.islandChecks?.[n] || []).map((c) => c.t), ...steps.flatMap((s) => s.building ? [s.building] : [])];
    const by = new Map(steps.map((s) => [s.good, s]));
    const rootOf = (good: string) => {
      let g = good;
      for (let k = 0; k < 12; k++) {
        const up = by.get(g)?.forGoods[0];
        if (!up || up === g) break;
        g = up;
      }
      return g;
    };
    for (const step of steps) {
      if (!step.building) {
        if (step.pooled && step.pooled+1e-9 >= step.importTpm && coveredByRoute(n,step.good,step.importTpm)) continue;
        if (step.importTpm >= 0.005)
          need[SHIP_IN + step.good] = {
            priority: step.priority, forGoods: step.forGoods, count: 1, good: step.good, root: rootOf(step.good), tpm: step.importTpm,
            alt: swapOptions(game, step.good, around, d.islandItems?.[n])[0],
            ...(step.full ? { full: true } : {}),
            ...(step.pooled && { pooled: step.pooled }),
          };
        continue;
      }
      // A silo is its own line: "build 1× Silo on Pig Farm" (build 176).
      const name = step.silo ? SILO_ON + step.building : step.building;
      // Only split a whole-building recommendation when its two uses
      // account for the entire order. Do not assign existing output twice.
      const row = step.plannedUse && step.good !== rootOf(step.good) && step.forGoods.length === 1 &&
        !step.silo && (plan?.rows ?? ledgers[n])?.find(r => r.name === step.good);
      if (row && row.consumers?.length === 1 && Math.abs(row.net + row.consumers[0].tpm) < 1e-9) {
        const { tier, tpm } = row.consumers[0];
        const rate = lineOut({t:step.building,done:true, s:step.newSilos === step.count ? 1 : 0}, game);
        const homes = Math.ceil(tpm / rate - 1e-9);
        if (rate > 0 && homes > 0 && homes < step.count &&
            Math.ceil((tpm + step.plannedUse!) / rate - 1e-9) === step.count) {
          need[name] = {newSilos:step.newSilos, feed:step.feed, priority:step.priority, forGoods:step.forGoods, count:step.count,
            good:step.good, root:rootOf(step.good),
            shared:{tier, residentUse:tpm, plannedUse:step.plannedUse!, rate, homes}};
          continue;
        }
      }
      const had = need[name];
      // Accepted factories are included in the forecast ledger before construction.
      const grainUses = step.grainUses?.map(use => use.planned || actual === d ||
        actual.islandChecks?.[n]?.some(c => c.done && !c.off && c.t.toLowerCase() === use.building.toLowerCase())
          ? use : { ...use, planned: true });
      need[name] = had
        ? { ...had, count: had.count + step.count }
        : { grainUses, newSilos: step.newSilos, feed: step.feed, priority: step.priority, forGoods: step.forGoods, count: step.count, good: step.good, root: rootOf(step.good) };
    }
    // Include an empty scope so reconciliation can withdraw the last
    // optional task on an otherwise supplied island.
    if (Object.keys(need).length || d.deferFirstHouseLifestyle?.[n]) out[n] = need;
  }
  return out;
}

// Catch-up and new unlocks price the full chain. The live checklist only
// reserves extra grain for a Brewery that is actually in the ready list.
// Reprice without Beer so standing mills, running malt production, imports,
// silo feed and spare capacity are all still accounted for.
const taskStepCache = new WeakMap<Slice, ReturnType<typeof buildSteps>>();
export function taskBuildSteps(d: Slice, game: Game) {
  const full = buildSteps(d, game);
  if (game !== "anno1800") return full;
  const cached = taskStepCache.get(d);
  if (cached) return cached;
  const result = { ...full };
  const quests = d.quests || [];
  for (const [name, steps] of Object.entries(full)) {
    if (!steps.Brewery || !steps["Grain Farm"]?.grainUses?.some(u => u.planned && u.building === "Malthouse")) continue;
    const setup = d.islandSetups?.[name];
    const task = (building: string) => quests[findTask(quests, name, building, taskKey("build", setup?.id, building))];
    const beer = task("Brewery");
    // A dedicated grain task parked with the rest of the recipe keeps its links.
    if (beer && (!beer.w || task("Grain Farm")?.w)) continue;
    const growth = { ...setup?.growth, off: [...skipped(d, name), "Beer"] };
    const without = buildSteps({ ...d, islandSetups: { ...d.islandSetups, [name]: { ...setup, growth } } }, game);
    const grain = without[name]?.["Grain Farm"];
    // A blocker is applied to the Brewery before recipeWaits moves its
    // dedicated suppliers. Keep that task alive so it can move with them.
    if (!grain && beer?.wb?.length && steps["Grain Farm"].forGoods?.length === 1 &&
        steps["Grain Farm"].forGoods?.[0] === "Malt") continue;
    result[name] = { ...steps };
    if (grain) result[name]["Grain Farm"] = grain;
    else delete result[name]["Grain Farm"];
  }
  // A saved route finishes setup even before a planned consumer is built.
  // Keep the full calculation available to production and shortage checks.
  const imports = arrangedImports(d);
  for (const [island, steps] of Object.entries(result)) {
    const open = Object.entries(steps).filter(([name,step]) =>
      !name.startsWith(SHIP_IN) || !imports.has(island,step.good));
    if (open.length !== Object.keys(steps).length) result[island] = Object.fromEntries(open);
  }
  taskStepCache.set(d, result);
  return result;
}

export function buildNeeds(d: Slice, game: Game, checklist = false): BuildNeeds {
  const steps = checklist ? taskBuildSteps(d, game) : buildSteps(d, game);
  const imports = !checklist && game === "anno1800" ? arrangedImports(d) : undefined;
  return Object.fromEntries(
    Object.entries(steps).map(([n, need]) => [
      n,
      Object.fromEntries(Object.entries(need)
        .filter(([b,w]) => !b.startsWith(SHIP_IN) || !imports?.has(n,w.good))
        .map(([b, w]) => [b, w.count])),
    ])
  );
}

/** What pressing Skip on this task would switch off, or null if it isn't one
 *  of the app's own: a "build N× X" skips the GOOD at the top of its chain
 *  (skip the Pig Farm and the Slaughterhouse goes with it — nobody wants pigs
 *  for their own sake); an unlock task ("Build Brick Factory") skips that
 *  building. `steps` lets a caller that already has buildSteps() reuse it. */
export function skipTarget(
  d: CompanionData, game: Game, q: QuestItem,
  steps: Record<string, Record<string, BuildWhy>> = buildSteps(d, game)
): { island: string; name: string } | null {
  if (q.done || !q.note) return null;
  const island = taskIsle(d, q);
  if (!island) return null;
  if (q.note === BUILD_TASK_NOTE) {
    const id = d.islandSetups?.[island]?.id;
    for (const [b, w] of Object.entries(steps[island] || {}))
      if (q.k ? q.k === taskKey("build", id, b) : taskRe(island, b).test(q.t.trim()))
        return { island, name: w.root };
    return null;
  }
  // The unlock queue's own wording and note ("150 Farmers · Pub, …").
  const m = /^build (.+)$/i.exec(q.t.trim().slice(island.length + 1).trim());
  return m && /^\d+ .+ · /.test(q.note) ? { island, name: m[1].trim() } : null;
}

/** The island a task is for: the one its key names (M14 stage 2b — by the
 *  island's permanent id), else the one its "Island: …" prefix names. */
export function taskIsle(d: Pick<CompanionData, "islands" | "islandSetups">, q: Pick<QuestItem, "t" | "k">): string | null {
  const kp = keyParts(q.k);
  if (kp) return (d.islands || []).find((n) => d.islandSetups?.[n]?.id === kp.islandId) || null;
  const t = q.t.trim().toLowerCase();
  return (d.islands || []).find((n) => t.startsWith(n.toLowerCase() + ":")) || null;
}

/** An island's permanent id by its name — what a task's key is made of. */
export type IdOf = (isle: string) => string | undefined;
export const islandIdOf = (d: Pick<CompanionData, "islandSetups">): IdOf => (isle) => d.islandSetups?.[isle]?.id;

/** The wording of a build task. No longer its handle (M14 stage 2b): the app
 *  finds its own task by the key it stamps on it (`QuestItem.k`); the wording
 *  is how a task from BEFORE keys, or one you typed in the same words, is
 *  still recognised. */
export const buildTaskText = (isle: string, building: string, n: number) =>
  building.startsWith(SHIP_IN)
    ? `${isle}: ship in ${building.slice(SHIP_IN.length)}`
    : `${isle}: build ${n}× ${building}`;
/** The pseudo-building a task's wording names — "Pig Farm", "Silo on Pig
 *  Farm", "Ship in Rum" — or null if it isn't worded like one of these. */
export function taskBuilding(text: string): string | null {
  const t = text.trim();
  const b = /build \d+× (.+)$/i.exec(t)?.[1];
  if (b) return b;
  const g = /: ship in (.+)$/i.exec(t)?.[1];
  return g ? SHIP_IN + g : null;
}
export const BUILD_TASK_NOTE =
  "Added from the island's ledger — record the building on the island and this ticks itself.";

function esc(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
/** The wording of the task for this island + building, whatever its count. */
function taskRe(isle: string, building: string): RegExp {
  return building.startsWith(SHIP_IN)
    ? new RegExp(`^${esc(isle)}:\\s*ship in ${esc(building.slice(SHIP_IN.length))}$`, "i")
    : new RegExp(`^${esc(isle)}:\\s*build \\d+× ${esc(building)}$`, "i");
}
/** The open task for this island + building: the one carrying its key, or —
 *  for a task with no key at all — the one worded like it. */
export function findTask(quests: QuestItem[], isle: string, building: string, key?: string): number {
  const re = taskRe(isle, building);
  return quests.findIndex((q) => !q.done && (q.k ? q.k === key : re.test(q.t.trim())));
}

/** What to do to the task list. Tasks are named by the task itself (the
 *  object in the list the plan was made from), never by their wording. */
export interface TaskPlan {
  add: { t: string; note: string; k?: string }[];
  /** Reword an open task — the count moved. */
  retext: { q: QuestItem; from: string; to: string }[];
  /** Tick these open tasks — the island makes enough now. */
  done: QuestItem[];
  /** Take these back — the DEMAND went away, nothing was built. Only ever
   *  applied to a task still carrying BUILD_TASK_NOTE, so a task you typed
   *  yourself is never removed. */
  drop: QuestItem[];
}

/** What the task list should do about the change from `before` to `after`. */
export function planBuildTasks(
  quests: QuestItem[],
  before: BuildNeeds,
  after: BuildNeeds,
  /** The edit was to residents or their consumption, not to what's built. A
   *  need that vanishes that way wasn't met — the residents box saves on every
   *  keystroke, and clearing it to retype must not "complete" a dozen tasks. */
  demandEdit = false,
  /** Island ids, for the tasks' keys. Without it tasks go by wording alone. */
  idOf: IdOf = () => undefined
): TaskPlan {
  const plan: TaskPlan = { add: [], retext: [], done: [], drop: [] };
  for (const [isle, need] of Object.entries(after)) {
    for (const [building, n] of Object.entries(need)) {
      const was = before[isle]?.[building] || 0;
      if (was === n) continue;
      const want = buildTaskText(isle, building, n);
      const k = taskKey("build", idOf(isle), building);
      const at = findTask(quests, isle, building, k);
      if (at >= 0) {
        // Same words in other capitals is the same task — leave your typing
        // be. So is a keyed task you have reworded: it is still found, and
        // still ticks itself, but its words are yours now.
        const t = quests[at].t.trim();
        if (t.toLowerCase() !== want.toLowerCase() && taskRe(isle, building).test(t))
          plan.retext.push({ q: quests[at], from: quests[at].t, to: want });
      } else if (n > was) {
        // New, or grown past a task already ticked/deleted. A shrinking need
        // with no open task is someone part-way through — leave them be.
        plan.add.push({ t: want, note: BUILD_TASK_NOTE, ...(k ? { k } : {}) });
      }
    }
  }
  for (const [isle, need] of Object.entries(before)) {
    for (const building of Object.keys(need)) {
      if (after[isle]?.[building]) continue;
      const at = findTask(quests, isle, building, taskKey("build", idOf(isle), building));
      if (at >= 0) (demandEdit ? plan.drop : plan.done).push(quests[at]);
    }
  }
  return plan;
}

/** Build 181 — the app's own open build tasks that no longer say what the
 *  ledger says: a count to reword, or a task to take back because nothing is
 *  short any more. The ordinary machinery only reacts to an EDIT, so when the
 *  sums themselves change (this build: chains sized by what is eaten) the
 *  tasks already queued would stay wrong for good. Only tasks still carrying
 *  BUILD_TASK_NOTE; nothing is ever added here — that is Catch up's job. */
export function staleBuildTasks(d: Slice & { quests: QuestItem[] }, game: Game, scope?: BuildNeeds): TaskPlan {
  const plan: TaskPlan = { add: [], retext: [], done: [], drop: [] };
  const mine = (d.quests || []).filter((q) => !q.done && q.note === BUILD_TASK_NOTE);
  if (!mine.length) return plan;
  const needs = scope ?? buildNeeds(d, game, true);
  const imports = game === "anno1800" ? arrangedImports(d) : undefined;
  for (const q of mine) {
    const ship = /^(.+?):\s*ship in (.+)$/i.exec(q.t.trim());
    const m = ship ? [ship[0], ship[1], "1", SHIP_IN + ship[2]] : /^(.+?):\s*build (\d+)× (.+)$/i.exec(q.t.trim());
    // Which island and building: the key says, else the wording.
    const kp = keyParts(q.k);
    if (kp ? kp.kind !== "build" : !m) continue;
    const named = kp ? taskIsle(d, q) : m![1].trim();
    if (named && ship && (!scope || named in scope) && imports?.has(named,ship[2])) {
      plan.done.push(q);
      continue;
    }
    const isle = named ? Object.keys(needs).find((n) => n.toLowerCase() === named.toLowerCase()) : undefined;
    // An island that takes no part (no residents typed) is left alone.
    if (!isle) {
      if (!scope && named && d.islands.some(n=>n.toLowerCase()===named.toLowerCase() &&
          Object.values(d.islandPop?.[n] ?? {}).some(v=>v>0))) plan.drop.push(q);
      continue;
    }
    const want = kp ? kp.name : m![3].trim().toLowerCase();
    const b = Object.keys(needs[isle]).find((k) => k.toLowerCase() === want);
    if (!b) plan.drop.push(q);
    else if (m && needs[isle][b] !== Number(m[2])) {
      const to = buildTaskText(isle, b, needs[isle][b]);
      // Already an open task with the right words: this one is the spare.
      if (d.quests.some((x) => x !== q && !x.done && x.t.trim().toLowerCase() === to.toLowerCase())) plan.drop.push(q);
      else plan.retext.push({ q, from: q.t, to });
    }
  }
  return plan;
}

/** The slices a shortfall can depend on. Compared by reference, so the
 *  commonest edits — typing a task, ticking one — cost nothing here. */
const WATCHED: (keyof Slice & keyof CompanionData)[] = [
  "islands",
  "islandChecks",
  "islandRegions",
  "islandPop",
  "popCfg",
  "islandLinks",
  "ships",
  "islandSetups",
  "islandTrade",
  // Build 183: fitting a specialist can change what a building eats.
  "islandItems",
];

/** The plan for one edit, or null when the edit couldn't have moved a
 *  shortfall (or the game has no ledger to read). */
const makeSig = (d: Slice) =>
  (d.islandLinks || []).filter((l) => l.make).map((l) => `${l.good}|${l.from}|${l.to}`).join(";").toLowerCase();

export function buildTaskPlan(prev: CompanionData, next: CompanionData, game: Game): TaskPlan | null {
  const prior = factories(prev, game);
  const planned = factories(next, game);
  const fresh = planned.filter(p => !prior.some(b => b.name === p.name && b.island === p.island));
  const cancelled = prior.some(p => !planned.some(b => b.name === p.name && b.island === p.island)
    && !next.islandChecks?.[p.island]?.some(c => c.done && c.t === p.name));
  const readyBeer = (d: CompanionData) => (d.quests || []).filter(q => !q.done && !q.w &&
    (keyParts(q.k)?.name === "brewery" || taskBuilding(q.t) === "Brewery")).map(q => taskIsle(d, q)).sort();
  const beerChanged = game === "anno1800" && prev.quests !== next.quests &&
    JSON.stringify(readyBeer(prev)) !== JSON.stringify(readyBeer(next));
  if (!fresh.length && !cancelled && !beerChanged && !WATCHED.some((k) => prev[k] !== next[k])) return null;
  const after = buildNeeds(next, game, true);
  const before = buildNeeds(prev, game, true);
  // A new consumer can deepen a shortage without changing the rounded
  // producer count. Surface a missing task only for the affected input.
  if (game === "anno1800" && prev.islandChecks !== next.islandChecks) {
    for (const [name, needs] of Object.entries(after)) {
      if (prev.islandChecks?.[name] === next.islandChecks?.[name] || !before[name]) continue;
      const old = new Map((settledLedgers(prev,game)[name] ?? []).map(r=>[r.name,r]));
      const current = new Map((settledLedgers(next,game)[name] ?? []).map(r=>[r.name,r]));
      const steps = taskBuildSteps(next,game)[name];
      for (const [building,count] of Object.entries(needs)) {
        if (before[name][building] !== count) continue;
        const good = steps[building].good;
        const row = current.get(good), prior = old.get(good);
        if (row && !row.traded && row.net < Math.min(0,prior?.net ?? 0)-1e-9 &&
            row.used > (prior?.used ?? 0)+1e-9) before[name][building] = 0;
      }
    }
  }
  // When this very edit adds a Brewery, include its grain in the same batch.
  if (game === "anno1800") for (const [name, need] of Object.entries(after)) {
    if (need.Brewery > (before[name]?.Brewery || 0) &&
        findTask(next.quests || [], name, "Brewery", taskKey("build", next.islandSetups?.[name]?.id, "Brewery")) < 0) {
      const grain = buildSteps(next, game)[name]?.["Grain Farm"];
      if (grain) need["Grain Farm"] = grain.count;
    }
  }
  // Skipping a good is not building it either: those tasks are withdrawn.
  // So is a new house count — it moves what residents eat, nothing was built.
  const offs = (d: CompanionData) =>
    JSON.stringify((d.islands || []).map((n) => [skipped(d, n), d.islandSetups?.[n]?.houses, d.islandSetups?.[n]?.quarters, d.islandSetups?.[n]?.purpose, d.islandSetups?.[n]?.prepare, d.islandSetups?.[n]?.importOnly, d.islandSetups?.[n]?.distribution, d.islandSetups?.[n]?.buildOn, d.islandSetups?.[n]?.noPool, d.islandSetups?.[n]?.keepLocal]));
  const demandEdit = (beerChanged && prev.islandChecks === next.islandChecks) || cancelled || fresh.length > 0 || prev.islandRegions !== next.islandRegions || prev.islandPop !== next.islandPop || prev.popCfg !== next.popCfg ||
    // A fitted specialist changes what is wanted, not what was built or shipped.
    prev.islandItems !== next.islandItems ||
    // Build 186: so does "make it on…" — nothing was built or shipped here.
    makeSig(prev) !== makeSig(next) ||
    (prev.islandSetups !== next.islandSetups && offs(prev) !== offs(next));
  // Re-evaluate unmet needs when a player raises or clears a reached limit.
  for (const island of prev.islands || []) {
    if (reachedNeedLimit(prev, island) && !reachedNeedLimit(next, island)) delete before[island];
  }
  const plan = planBuildTasks(next.quests || [], before, after, demandEdit, islandIdOf(next));
  if (game === "anno1800" && plan.drop.length) {
    const imports = arrangedImports(next);
    plan.drop = plan.drop.filter(q => {
      const island = taskIsle(next,q);
      const name = taskBuilding(q.t);
      if (q.note !== BUILD_TASK_NOTE || !island || !name?.startsWith(SHIP_IN) ||
          !imports.has(island,name.slice(SHIP_IN.length))) return true;
      plan.done.push(q);
      return false;
    });
  }
  plan.add = plan.add.filter(q => !reachedNeedLimit(next, taskIsle(next, q) ?? ""));
  return plan.add.length || plan.retext.length || plan.done.length || plan.drop.length
    ? plan
    : null;
}

/** Build 154 — "catch up". Everything above reacts to a CHANGE, on purpose, so
 *  a save that was already set up shows an empty list: its shortfalls and the
 *  unlocks it passed all predate the watching. This is the one-press answer —
 *  the same plan as if every island had just been entered from nothing:
 *  a task per standing shortfall (an open one with a stale count is reworded,
 *  never doubled) plus the unlock to-dos each island has already passed.
 *  Pure; the store's `catchUp` applies it, and pressing twice adds nothing. */
export function catchUpPlan(d: CompanionData, game: Game, only?: string | null): TaskPlan {
  // `only` (build 155): one island's share — the Tasks page's island filter.
  // Build 170: a paused island is owed nothing — its tasks are out of the list.
  const mine = (n: string) =>
    (!only || n.toLowerCase() === only.toLowerCase()) && !islandPaused(d.islandSetups?.[n]) && !reachedNeedLimit(d, n);
  const needs = Object.fromEntries(Object.entries(buildNeeds(d, game)).filter(([n]) => mine(n)));
  const plan = planBuildTasks(d.quests || [], {}, needs, false, islandIdOf(d));
  for (const isle of (d.islands || []).filter(mine)) {
    // An expedition is once per save: don't offer it from two islands at once.
    for (const u of passedUnlocks(d, game, isle)) {
      const trip = / expedition$/.test(u.t) ? u.t.slice(u.t.indexOf(": ")) : "";
      if (trip && plan.add.some((a) => a.t.endsWith(trip))) continue;
      plan.add.push(u);
    }
    // Build 156: and the standing "reach the next milestone" task, which is
    // all a brand-new island has to be told.
    const grow = missingGrowth(d, game, isle);
    if (grow) plan.add.push(grow);
  }
  return plan;
}

/** Build 171: is this one of the app's OWN open tasks — a shortfall build, an
 *  unlock, the standing "reach …", "move the residents out"? The handle is the
 *  note each writer stamps, so a task you typed is never one, even with the
 *  same wording. (A check-in is left out: 👁 writes those by hand too.) */
export function isAutoTask(q: QuestItem): boolean {
  const n = q.note || "";
  return !q.done && (!!keyParts(q.k) || n === BUILD_TASK_NOTE || n.startsWith(GROW_NOTE) || n.startsWith(LEAVE_NOTE) ||
    (/^\d+ [^·]+ · /.test(n) && /: (Build|Plan|Prepare) /.test(q.t)));
}

/** M14 stage 2b — give the app's own tasks their key where they have none: a
 *  task written before keys existed, one written while its island had no id
 *  yet, or one that lost its key on a trip through /legacy.html. This is the
 *  one place a task is still recognised by its wording and note; everything
 *  after goes by the key. Pure; hands back `d` itself when there is nothing
 *  to do. A task you typed (no app note) never gets one. */
export function keyTasks<D extends Pick<CompanionData, "islands" | "islandSetups" | "quests">>(d: D): D {
  let hit = false;
  const lower = (x: string) => x.trim().toLowerCase();
  const quests = (d.quests || []).map((q) => {
    // A key carried into a copied save names its island by name (taskKey.ts):
    // it takes the copy's island id — or goes, if that island is not here.
    const np = nameParts(q.k);
    if (np) {
      const to = (d.islands || []).find((n) => n === np.island);
      const k = to && taskKey(np.kind, d.islandSetups?.[to]?.id, np.name);
      if (to && !k) return q;
      hit = true;
      const { k: _old, ...rest } = q;
      return k ? withKey(rest as typeof q, k) : (rest as typeof q);
    }
    if (q.k || !q.note) return q;
    const isle = (d.islands || []).find((n) => lower(q.t).startsWith(n.toLowerCase() + ":"));
    const id = isle && d.islandSetups?.[isle]?.id;
    if (!isle || !id) return q;
    const body = q.t.trim().slice(isle.length + 1).trim();
    let k: string | undefined;
    if (q.note === BUILD_TASK_NOTE) {
      const b = taskBuilding(q.t);
      if (b) k = taskKey("build", id, b);
    } else if (q.note.startsWith(GROW_NOTE)) {
      if (/^reach \d+ .+$/i.test(body)) k = taskKey("grow", id);
    } else if (q.note.startsWith(LEAVE_NOTE)) {
      if (lower(q.t) === lower(leaveText(isle))) k = taskKey("leave", id);
    } else if (/^\d+ [^·]+ · /.test(q.note) && /^(Build|Plan|Prepare) /.test(body)) {
      k = taskKey("unlock", id, body);
    }
    if (!k) return q;
    hit = true;
    return withKey(q, k);
  });
  return hit ? { ...d, quests } : d;
}
