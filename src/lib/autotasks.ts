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
import { applyContracts, harbour, islandPaused, pier, running } from "./islandSetup";
import { buildingWorkforce, staffing } from "./workforce";
import { GAME_CONTENT, type Game } from "./games";
import { placedSwaps, swapOptions } from "./items";
import { SILO_ON, applyExternalTrade, applyTrade, constructionSteps, islandLedger, siloRoom, type LedgerRow } from "./ledger";
import { empirePop } from "./lifestyle";
import { GROW_NOTE, LEAVE_NOTE, missingGrowth, passedUnlocks } from "./progression";
import type { CompanionData, QuestItem } from "./store";

type Slice = Pick<
  CompanionData,
  | "islands"
  | "islandChecks"
  | "islandRegions"
  | "islandPop"
  | "popCfg"
  | "islandLinks"
  | "ships"
  | "islandSetups"
  | "islandTrade"
> & Partial<Pick<CompanionData, "islandItems">>;

/** Every island's ledger AFTER trade — the one settled picture the island
 *  cards, the route board and these tasks all read. Trade moves goods between
 *  islands, so no island's rows can be finished alone. */
export function settledLedgers(
  d: Slice, game: Game,
  /** Build 180: ignore staffing — every building at full output. Build advice
   *  and tasks are priced on this, so being short of workers asks for HOUSES
   *  (on the island card) rather than for more farms to staff. */
  full = false
): Record<string, LedgerRow[]> {
  const regionNum = GAME_CONTENT[game].regionNum;
  // Ticked links, plus every ship route whose from/to/cargo are all filled in
  // — a recorded route already says the same thing.
  const flows = [
    ...(d.islandLinks || []),
    ...(d.ships || []).flatMap((s) =>
      s.from && s.to && s.cargo?.length
        ? s.cargo.map((g) => ({ good: g, from: s.from!, to: s.to! }))
        : []
    ),
  ];
  // Build 186: "make it on…" links. What the destination lacks is asked of the
  // source as demand, so the SOURCE's ledger goes short and gets the build
  // task. Settled by repetition, since a source can itself be supplied.
  const lc = (x: string) => x.trim().toLowerCase();
  const makes = (d.islandLinks || []).filter((l) => l.make);
  const madeAway = new Set(makes.map((l) => `${l.good}|${l.from}`.toLowerCase()));
  const isle = (name: string) => (d.islands || []).find((n) => lc(n) === lc(name));
  let ledgers: Record<string, LedgerRow[]> = {};
  const regions: Record<string, number> = {};
  const empire = empirePop(d.islandPop);
  let extra: Record<string, Record<string, number>> = {};
  let asked: { from: string; to: string; name: string; amt: number }[] = [];
  for (let round = 0; round < (makes.length ? 6 : 1); round++) {
    ledgers = {};
    for (const n of d.islands || []) {
      regions[n] = regionNum[(d.islandRegions || {})[n] || ""] || 0;
      // Resident consumption lands here, BEFORE applyTrade, so links serve what
      // the population really leaves uncovered.
      const items = (d.islandChecks || {})[n] || [];
      const rkey = (d.islandRegions || {})[n] || "";
      // Build 181: what this island ships away — those makers run flat out.
      const flatOut = new Set<string>([
        ...flows.filter((f) => f.from.toLowerCase() === n.toLowerCase() && !madeAway.has(`${f.good}|${f.from}`.toLowerCase())).map((f) => f.good.toLowerCase()),
        ...(d.islandSetups?.[n]?.deals || []).filter((x) => x.active).map((x) => x.give.toLowerCase()),
      ]);
      const ratio = full ? {} : staffing(items, (d.islandPop || {})[n] || {}, rkey, game, running(items, pier));
      ledgers[n] = islandLedger(
        items,
        game,
        regions[n],
        (d.islandPop || {})[n],
        d.popCfg,
        d.popCfg?.supply?.[n],
        d.islandSetups?.[n]?.houses,
        {
          empire, region: regions[n], flatOut, extra: extra[n],
          quarters: d.islandSetups?.[n]?.quarters,
          swap: placedSwaps(game, d.islandItems?.[n]),
          staff: Object.keys(ratio).length
            ? (b) => ratio[buildingWorkforce(b, rkey, game)?.tier || ""] ?? 1
            : undefined,
        }
      );
      const setup = d.islandSetups?.[n];
      if (setup && GAME_CONTENT[game].portRegions?.includes(d.islandRegions?.[n]) &&
          running(d.islandChecks?.[n] || [], harbour)) {
        applyContracts(ledgers[n], setup);
      }
    }
    // A "make it on" link carries what was asked for and no more.
    applyTrade(ledgers, regions, flows.filter((f) => !("make" in f && f.make)), game);
    // ⚓ goods bought in from off the map — last, because applyTrade re-prices
    // every fix from what the islands left uncovered.
    applyExternalTrade(ledgers, d.islandTrade || {});
    if (!makes.length) break;
    // What each destination would have had to build for a good made
    // elsewhere — a root shortage or one deep in a chain (Copper for Glasses)
    // alike — is what its maker is asked for.
    const next: typeof extra = {};
    asked = [];
    for (const to of d.islands || []) {
      const mine = makes.filter((l) => lc(l.to) === lc(to) && isle(l.from));
      if (!mine.length) continue;
      const away: Record<string, number> = {};
      for (const l of mine) away[lc(l.good)] = 0;
      constructionSteps(ledgers[to], game, regions[to], [...(d.islandTrade?.[to] || []), ...skipped(d, to)],
        undefined, placedSwaps(game, d.islandItems?.[to]), away);
      const seen = new Set<string>();
      for (const l of mine) {
        const g = lc(l.good);
        if (seen.has(g) || away[g] <= 1e-9) continue;
        seen.add(g);
        const from = isle(l.from)!;
        const name = ledgers[to].find((r) => lc(r.name) === g)?.name || l.good;
        (next[from] ??= {})[name] = (next[from][name] || 0) + away[g];
        asked.push({ from, to, name, amt: away[g] });
      }
    }
    if (JSON.stringify(next) === JSON.stringify(extra)) break;
    extra = next;
  }
  // A good the destination is itself short of counts as delivered — the
  // shortage now shows where the work is (the maker's row carries it as used).
  for (const a of asked) {
    const dst = ledgers[a.to].find((r) => r.name === a.name);
    const src = ledgers[a.from].find((r) => lc(r.name) === lc(a.name));
    if (src) (src.exp ??= []).push({ to: a.to, tpm: a.amt });
    if (!dst || dst.net > -1e-9) continue;
    const amt = Math.min(a.amt, -dst.net);
    dst.produced += amt;
    dst.net += amt;
    (dst.imp ??= []).push({ from: a.from, tpm: amt });
    if (dst.net > -1e-9) delete dst.fix;
  }
  return ledgers;
}

/** island → building → how many the ledger says to build. */
export type BuildNeeds = Record<string, Record<string, number>>;

/** What a "build N× X" is FOR (build 163): the good the building makes and
 *  the good at the top of its chain — Pig Farm → Pigs, for Sausages. The task
 *  list shows it, and skipping a task skips that top good. */
export interface BuildWhy { count: number; good: string; root: string; /** ship-in only: t/min wanted */ tpm?: number;
  /** ship-in only: a specialist that would make the building eat something else */
  alt?: { item: string; socket: string; building: string; to: string } }

/** Build 182 — a good the island is short of and CANNOT make (Rum in the Old
 *  World, Cotton Fabric for the Fur Dealer) is a task too: "Island: ship in
 *  Rum". It rides the build-task machinery as a pseudo-building with this
 *  prefix, the way a silo does, so it ticks itself when a trade link, a ship
 *  route or "buy in" covers the good. No amount in the wording — the amount
 *  moves with every house, and the wording is the handle. */
export const SHIP_IN = "Ship in ";

/** Goods and buildings you've said you aren't doing on this island (the
 *  Skip button, build 163). Rides `growth.off`, which the unlock steps
 *  already honoured for building names. */
const skipped = (d: Slice, n: string): string[] => d.islandSetups?.[n]?.growth?.off || [];

/** Build 187: goods another island has been asked to make for this one. */
export const madeFor = (d: Pick<Slice, "islandLinks">, n: string): string[] =>
  (d.islandLinks || []).filter((l) => l.make && l.to.trim().toLowerCase() === n.trim().toLowerCase()).map((l) => l.good);

/** island → building → count and what it is for. */
export function buildSteps(d: Slice, game: Game): Record<string, Record<string, BuildWhy>> {
  const out: Record<string, Record<string, BuildWhy>> = {};
  const ledgers = settledLedgers(d, game, true);
  const empire = empirePop(d.islandPop);
  for (const n of d.islands || []) {
    const pop = (d.islandPop || {})[n] || {};
    // Build 186: …or an island asked to make something for another one.
    const makesFor = (d.islandLinks || []).some((l) => l.make && l.from.trim().toLowerCase() === n.trim().toLowerCase());
    if (!Object.values(pop).some((v) => v > 0) && !makesFor) continue;
    const need: Record<string, BuildWhy> = {};
    const region = GAME_CONTENT[game].regionNum[d.islandRegions?.[n] || ""] || 0;
    // A skipped good is treated like one bought in: nothing is priced for it
    // or for the chain beneath it. (The ledger itself still shows it short —
    // skipping silences the to-do, it doesn't pretend the island is supplied.)
    const steps = constructionSteps(ledgers[n] || [], game, region, [
      ...(d.islandTrade?.[n] || []),
      ...skipped(d, n),
      ...madeFor(d, n),
    ], siloRoom(d.islandChecks?.[n] || [], game, d.islandRegions?.[n] || "", empire),
      placedSwaps(game, d.islandItems?.[n]));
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
        if (step.importTpm >= 0.005)
          need[SHIP_IN + step.good] = {
            count: 1, good: step.good, root: rootOf(step.good), tpm: step.importTpm,
            alt: swapOptions(game, step.good, around, d.islandItems?.[n])[0],
          };
        continue;
      }
      // A silo is its own line: "build 1× Silo on Pig Farm" (build 176).
      const name = step.silo ? SILO_ON + step.building : step.building;
      const had = need[name];
      need[name] = had
        ? { ...had, count: had.count + step.count }
        : { count: step.count, good: step.good, root: rootOf(step.good) };
    }
    if (Object.keys(need).length) out[n] = need;
  }
  return out;
}

export function buildNeeds(d: Slice, game: Game): BuildNeeds {
  return Object.fromEntries(
    Object.entries(buildSteps(d, game)).map(([n, need]) => [
      n,
      Object.fromEntries(Object.entries(need).map(([b, w]) => [b, w.count])),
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
  const t = q.t.trim().toLowerCase();
  const island = (d.islands || []).find((n) => t.startsWith(n.toLowerCase() + ":"));
  if (!island) return null;
  if (q.note === BUILD_TASK_NOTE) {
    for (const [b, w] of Object.entries(steps[island] || {}))
      if (taskRe(island, b).test(q.t.trim()))
        return { island, name: w.root };
    return null;
  }
  // The unlock queue's own wording and note ("150 Farmers · Pub, …").
  const m = /^build (.+)$/i.exec(q.t.trim().slice(island.length + 1).trim());
  return m && /^\d+ .+ · /.test(q.note) ? { island, name: m[1].trim() } : null;
}

/** The wording, and the only handle on an auto task — quests have no ids. */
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
/** The open task for this island + building, whatever count it currently says. */
function taskRe(isle: string, building: string): RegExp {
  return building.startsWith(SHIP_IN)
    ? new RegExp(`^${esc(isle)}:\\s*ship in ${esc(building.slice(SHIP_IN.length))}$`, "i")
    : new RegExp(`^${esc(isle)}:\\s*build \\d+× ${esc(building)}$`, "i");
}
function findTask(quests: QuestItem[], isle: string, building: string): number {
  const re = taskRe(isle, building);
  return quests.findIndex((q) => !q.done && re.test(q.t.trim()));
}

export interface TaskPlan {
  add: { t: string; note: string }[];
  /** Reword an open task (by its current text) — the count moved. */
  retext: { from: string; to: string }[];
  /** Tick these open tasks (by text) — the island makes enough now. */
  done: string[];
  /** Take these back (by text) — the DEMAND went away, nothing was built.
   *  Only ever applied to a task still carrying BUILD_TASK_NOTE, so a task
   *  you typed yourself is never removed. */
  drop: string[];
}

/** What the task list should do about the change from `before` to `after`. */
export function planBuildTasks(
  quests: QuestItem[],
  before: BuildNeeds,
  after: BuildNeeds,
  /** The edit was to residents or their consumption, not to what's built. A
   *  need that vanishes that way wasn't met — the residents box saves on every
   *  keystroke, and clearing it to retype must not "complete" a dozen tasks. */
  demandEdit = false
): TaskPlan {
  const plan: TaskPlan = { add: [], retext: [], done: [], drop: [] };
  for (const [isle, need] of Object.entries(after)) {
    for (const [building, n] of Object.entries(need)) {
      const was = before[isle]?.[building] || 0;
      if (was === n) continue;
      const want = buildTaskText(isle, building, n);
      const at = findTask(quests, isle, building);
      if (at >= 0) {
        // Same words in other capitals is the same task — leave your typing be.
        if (quests[at].t.trim().toLowerCase() !== want.toLowerCase())
          plan.retext.push({ from: quests[at].t, to: want });
      } else if (n > was) {
        // New, or grown past a task already ticked/deleted. A shrinking need
        // with no open task is someone part-way through — leave them be.
        plan.add.push({ t: want, note: BUILD_TASK_NOTE });
      }
    }
  }
  for (const [isle, need] of Object.entries(before)) {
    for (const building of Object.keys(need)) {
      if (after[isle]?.[building]) continue;
      const at = findTask(quests, isle, building);
      if (at >= 0) (demandEdit ? plan.drop : plan.done).push(quests[at].t);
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
export function staleBuildTasks(d: Slice & { quests: QuestItem[] }, game: Game): TaskPlan {
  const plan: TaskPlan = { add: [], retext: [], done: [], drop: [] };
  const mine = (d.quests || []).filter((q) => !q.done && q.note === BUILD_TASK_NOTE);
  if (!mine.length) return plan;
  const needs = buildNeeds(d, game);
  for (const q of mine) {
    const ship = /^(.+?):\s*ship in (.+)$/i.exec(q.t.trim());
    const m = ship ? [ship[0], ship[1], "1", SHIP_IN + ship[2]] : /^(.+?):\s*build (\d+)× (.+)$/i.exec(q.t.trim());
    if (!m) continue;
    const isle = Object.keys(needs).find((n) => n.toLowerCase() === m[1].trim().toLowerCase());
    // An island that takes no part (no residents typed) is left alone.
    if (!isle) continue;
    const b = Object.keys(needs[isle]).find((k) => k.toLowerCase() === m[3].trim().toLowerCase());
    if (!b) plan.drop.push(q.t);
    else if (needs[isle][b] !== Number(m[2])) {
      const to = buildTaskText(isle, b, needs[isle][b]);
      // Already an open task with the right words: this one is the spare.
      if (d.quests.some((x) => !x.done && x.t.trim().toLowerCase() === to.toLowerCase())) plan.drop.push(q.t);
      else plan.retext.push({ from: q.t, to });
    }
  }
  return plan;
}

/** The slices a shortfall can depend on. Compared by reference, so the
 *  commonest edits — typing a task, ticking one — cost nothing here. */
const WATCHED: (keyof Slice)[] = [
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
  if (!WATCHED.some((k) => prev[k] !== next[k])) return null;
  const after = buildNeeds(next, game);
  const before = buildNeeds(prev, game);
  // Skipping a good is not building it either: those tasks are withdrawn.
  // So is a new house count — it moves what residents eat, nothing was built.
  const offs = (d: CompanionData) =>
    JSON.stringify((d.islands || []).map((n) => [skipped(d, n), d.islandSetups?.[n]?.houses, d.islandSetups?.[n]?.quarters]));
  const demandEdit = prev.islandRegions !== next.islandRegions || prev.islandPop !== next.islandPop || prev.popCfg !== next.popCfg ||
    // A fitted specialist changes what is wanted, not what was built or shipped.
    prev.islandItems !== next.islandItems ||
    // Build 186: so does "make it on…" — nothing was built or shipped here.
    makeSig(prev) !== makeSig(next) ||
    (prev.islandSetups !== next.islandSetups && offs(prev) !== offs(next));
  const plan = planBuildTasks(next.quests || [], before, after, demandEdit);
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
    (!only || n.toLowerCase() === only.toLowerCase()) && !islandPaused(d.islandSetups?.[n]);
  const needs = Object.fromEntries(Object.entries(buildNeeds(d, game)).filter(([n]) => mine(n)));
  const plan = planBuildTasks(d.quests || [], {}, needs);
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
  return !q.done && (n === BUILD_TASK_NOTE || n.startsWith(GROW_NOTE) || n.startsWith(LEAVE_NOTE) ||
    (/^\d+ [^·]+ · /.test(n) && /: (Build|Plan|Prepare) /.test(q.t)));
}
