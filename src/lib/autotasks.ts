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
import { applyContracts, harbour, running } from "./islandSetup";
import { GAME_CONTENT, type Game } from "./games";
import { applyExternalTrade, applyTrade, constructionSteps, islandLedger, type LedgerRow } from "./ledger";
import { missingGrowth, passedUnlocks } from "./progression";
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
>;

/** Every island's ledger AFTER trade — the one settled picture the island
 *  cards, the route board and these tasks all read. Trade moves goods between
 *  islands, so no island's rows can be finished alone. */
export function settledLedgers(d: Slice, game: Game): Record<string, LedgerRow[]> {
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
  const ledgers: Record<string, LedgerRow[]> = {};
  const regions: Record<string, number> = {};
  for (const n of d.islands || []) {
    regions[n] = regionNum[(d.islandRegions || {})[n] || ""] || 0;
    // Resident consumption lands here, BEFORE applyTrade, so links serve what
    // the population really leaves uncovered.
    ledgers[n] = islandLedger(
      (d.islandChecks || {})[n] || [],
      game,
      regions[n],
      (d.islandPop || {})[n],
      d.popCfg,
      d.popCfg?.supply?.[n]
    );
    const setup = d.islandSetups?.[n];
    if (setup && GAME_CONTENT[game].portRegions?.includes(d.islandRegions?.[n]) &&
        running(d.islandChecks?.[n] || [], harbour)) {
      applyContracts(ledgers[n], setup);
    }
  }
  applyTrade(ledgers, regions, flows, game);
  // ⚓ goods bought in from off the map — last, because applyTrade re-prices
  // every fix from what the islands left uncovered.
  applyExternalTrade(ledgers, d.islandTrade || {});
  return ledgers;
}

/** island → building → how many the ledger says to build. */
export type BuildNeeds = Record<string, Record<string, number>>;

export function buildNeeds(d: Slice, game: Game): BuildNeeds {
  const out: BuildNeeds = {};
  const ledgers = settledLedgers(d, game);
  for (const n of d.islands || []) {
    const pop = (d.islandPop || {})[n] || {};
    if (!Object.values(pop).some((v) => v > 0)) continue;
    const need: Record<string, number> = {};
    const region = GAME_CONTENT[game].regionNum[d.islandRegions?.[n] || ""] || 0;
    for (const step of constructionSteps(ledgers[n] || [], game, region, d.islandTrade?.[n])) {
      if (step.building) need[step.building] = (need[step.building] || 0) + step.count;
    }
    if (Object.keys(need).length) out[n] = need;
  }
  return out;
}

/** The wording, and the only handle on an auto task — quests have no ids. */
export const buildTaskText = (isle: string, building: string, n: number) =>
  `${isle}: build ${n}× ${building}`;
export const BUILD_TASK_NOTE =
  "Added from the island's ledger — record the building on the island and this ticks itself.";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The open task for this island + building, whatever count it currently says. */
function findTask(quests: QuestItem[], isle: string, building: string): number {
  const re = new RegExp(`^${esc(isle)}:\\s*build \\d+× ${esc(building)}$`, "i");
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
];

/** The plan for one edit, or null when the edit couldn't have moved a
 *  shortfall (or the game has no ledger to read). */
export function buildTaskPlan(prev: CompanionData, next: CompanionData, game: Game): TaskPlan | null {
  if (!WATCHED.some((k) => prev[k] !== next[k])) return null;
  const after = buildNeeds(next, game);
  const before = buildNeeds(prev, game);
  const demandEdit = prev.islandRegions !== next.islandRegions || prev.islandPop !== next.islandPop || prev.popCfg !== next.popCfg;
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
  const mine = (n: string) => !only || n.toLowerCase() === only.toLowerCase();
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
