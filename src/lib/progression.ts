import type { CompanionData, QuestItem } from "./store";
import { GAME_CONTENT, type Game } from "./games";
import { needLimit } from "./needLimit";
import { growthLines as lines, productionPlan } from "./productionPlan";
import { GOODS, POP } from "./data";
import { growthCeiling, growthTier, describeGoals, exportGoals, harbour, islandPaused, commutes, pier, running } from "./islandSetup";
import buildings from "./unlocks-1800.json";
import { keyParts, taskKey, withKey } from "./taskKey";

/** An island's permanent id — what its tasks' keys are made of. */
const idOf = (d: CompanionData, island: string) => d.islandSetups?.[island]?.id;
/** The island a task is for: by its key, else by `named` (its wording). */
function isleOf(d: CompanionData, q: QuestItem, named: (n: string) => boolean): string | undefined {
  const kp = keyParts(q.k);
  return (d.islands || []).find(n => (kp ? idOf(d, n) === kp.islandId : named(n)));
}

const home = lines.ow;
export const extras = ["Docklands", "Enbesa", "Cape Trelawney", "Arctic"];
// Anno 1800 Wiki, destination pages and The Passage DLC. Story gates
// can still apply. A destination only needs one expedition across the save.
const voyages: [string, number, string, string][] = [
  ["artisans", 1, "nw", "New World"], ["artisans", 100, "en", "Enbesa"],
  ["artisans", 700, "ct", "Cape Trelawney"], ["engineers", 1, "ar", "Arctic"],
];
const services = new Set(["Pub", "Fire Station", "Trade Union", "Church", "Police Station",
  "School", "Town Hall", "Variety Theatre", "Zoo", "Hospital", "University", "Museum",
  "Oil Power Plant", "Steam Shipyard", "Bank", "Members Club", "World's Fair", "Chapel",
  "Boxing Arena", "Ranger Station", "Arctic Lodge", "Musicians' Court", "Monastery",
  "Mezcal Bar", "Beach", "Samba School", "Cinema", "Grand Stadium", "Sailing Shipyard"]);
/** Build 172: is this automatic task for a tier ABOVE the island's cap?
 *  "Davidsfarm will never go above Workers — and not Workers yet." A cap
 *  already stopped new milestones; the tasks it had queued for higher tiers,
 *  and the builds that feed only those tiers, stayed in the list. Two cases,
 *  both read off what the task already carries:
 *   · an unlock task — its note names the tier that unlocked it;
 *   · a shortfall build — `root` is the good at the top of its chain; hidden
 *     when residents eat it but no tier at or under the cap does. A good
 *     nobody eats (bricks) is construction, and never hidden.
 *  No cap = never. Pure, a view rule like pause: nothing is deleted. */
export function aboveCap(d: CompanionData, island: string, q: { t: string; note?: string }, root?: string): boolean {
  if (voyages.some(([, , , name]) => q.t.endsWith(": Prepare " + name + " expedition"))) return false;
  const line = tierLine(d, island);
  const cap = growthTier(d.islandSetups?.[island], line);
  const purpose = d.islandSetups?.[island]?.purpose;
  if (root && exportGoals(purpose).some(o => o.good === root)) return false;
  const limit = needLimit(purpose?.through);
  const gate = /^(\d+) ([^·]+?) · /.exec(q.note || "");
  if (limit && gate && gate[2] === POP[limit.tier].lbl && Number(gate[1]) > limit.at) return true;
  if (!cap || !line.includes(cap)) return false;
  const allowed = line.slice(0, line.indexOf(cap) + 1);
  const lbl = gate?.[2];
  if (lbl && /: (Build|Plan|Prepare) /.test(q.t)) {
    const tier = Object.keys(POP).find(k => POP[k].lbl.toLowerCase() === lbl.trim().toLowerCase());
    return !!tier && (!allowed.includes(tier) || Number(gate![1]) > growthCeiling(d.islandSetups?.[island], tier));
  }
  if (!root) return false;
  const eaters = Object.keys(POP).filter(t =>
    Object.keys(POP[t].n).some(gid => GOODS[gid]?.name.toLowerCase() === root.toLowerCase()));
  return eaters.length > 0 && !eaters.some(t => allowed.includes(t));
}
/** The reason line for one of the app's own "Island: Build X" unlock tasks —
 *  null for anything else (a typed task, a shortfall task, an expedition). */
export function unlockWhy(q: { t: string; note?: string }): string | null {
  const at = /^(\d+ [^·]+?) · /.exec(q.note || "")?.[1];
  const name = /: Build (.+)$/.exec(q.t.trim())?.[1];
  // Keep previously accepted Depot tasks usable. New depots are recorded
  // directly in inventory as storage needs grow.
  if (!at || !name || !(services.has(name) || optional.has(name) || name === "Depot")) return null;
  return `Unlocked at ${at}.`;
}
/** Where a NEW task goes: the end of the open list, always (build 160). That
 *  is just after the last open task — NOT "before the first parked or done
 *  one", which is only the same thing while the array is perfectly
 *  partitioned. It wasn't: a typed task was appended after the completed
 *  ones, so every automatic task written later landed above it. */
export function openEnd(quests: QuestItem[]): number {
  for (let i = quests.length - 1; i >= 0; i--) if (!quests[i].done && !quests[i].w) return i + 1;
  const f = quests.findIndex(q => q.w || q.done);
  return f < 0 ? quests.length : f;
}
// Resident services stay automatic. Production for resident needs comes
// from the ledger. Offer infrastructure and industry separately, once per island.
const placed = new Set(["Trade Union", "Town Hall", "Arctic Lodge"]);
// Keep accepted quests readable, but retire these choices even in old saves.
const retiredSuggestions = new Set(["Quay", "Mounted Guns", "Cannon Tower", "Flame Tower", "Big Betty"]);
const optional = new Set([
  ...placed, "Fire Station", "Police Station", "Hospital", "Ranger Station",
  "Fire Department", "Police Headquarters", "City Hospital", "Zoo", "Museum",
  "Grand Stadium", "World's Fair", "Public Mooring", "Harbourmaster's Office",
  "Sailing Shipyard", "Steam Shipyard", "Pier", "Repair Crane", "Sailmakers",
  "Mounted Guns", "Cannon Tower", "Flame Tower", "Big Betty", "Weapon Factory",
  "Heavy Weapons Factory", "Saltpetre Works", "Dynamite Factory", "Motor Assembly Line",
  "Clay Pit", "Clay Harvester", "Brick Factory", "Brick Dry-House", "Steelworks",
  "Charcoal Kiln", "Coal Mine", "Furnace", "Sand Mine", "Glassmakers", "Window Makers",
  "Limestone Quarry", "Concrete Factory", "Oil Refinery", "Oil Harbour", "Oil Store",
  "Oil Power Plant", "Power Station", "Arctic Gas Mine", "Radio Tower",
]);
// The unlock catalogue also supports old planned tasks. Only offer projects
// and construction materials automatically, in either task view.
export const construction = new Set(["Clay Pit", "Clay Harvester", "Brick Factory", "Brick Dry-House",
  "Steelworks", "Window Makers", "Concrete Factory"]);
export function showSuggestion(name: string) {
  return !retiredSuggestions.has(name) && (!optional.has(name) || construction.has(name) ||
    name === "World's Fair" || name === "Grand Stadium");
}
const oldChoice = " · Optional building · ";
const choiceMark = " · Planned building · ";
// Pre-chain choices get one planning edit. Once converted, deleted supplier
// tasks stay deleted across reloads like any other automatic task.
export function upgradeChoice(q: QuestItem): QuestItem {
  if (q.done || !q.note?.includes(oldChoice)) return q;
  const next = { ...q, note: q.note.replace(oldChoice, choiceMark) };
  return chosenBuilding(next) ? next : q;
}
export function chosenBuilding(q: QuestItem) {
  const name = q.note?.split(choiceMark)[1];
  return name && q.t.endsWith(": Build " + name) ? name : undefined;
}
type Step = { at: number; names: string[]; actions: string[] };
/** The tiers this island's region can house, lowest first — what the cap
 *  picker offers. */
export function tierLine(d: CompanionData, island: string): string[] {
  return lines[d.islandRegions?.[island] || "ow"] || [];
}
function track(d: CompanionData, island: string) {
  const role = d.islandSetups?.[island]?.role;
  const line = tierLine(d, island);
  if (role === "industry") return [];
  // Build 163: a cap ends the line at that tier — its own milestones still
  // come, the next tier's never do.
  const cap = growthTier(d.islandSetups?.[island], line);
  if (cap && line.includes(cap)) return line.slice(0, line.indexOf(cap) + 1);
  if (role === "workforce" && line === home) return home.slice(0, 2);
  return line;
}
function peak(d: CompanionData, island: string, tier: string) {
  return Math.max(d.islandPop?.[island]?.[tier] || 0, d.islandSetups?.[island]?.growth?.peak?.[tier] || 0);
}

// Growth milestones use the island's own high-water mark. A temporary
// population dip must not restart suggestions after the chosen unlock.
export function reachedNeedLimit(d: CompanionData, island: string) {
  const limit = needLimit(d.islandSetups?.[island]?.purpose?.through);
  if (!limit) return false;
  const line = tierLine(d, island);
  const index = line.indexOf(limit.tier);
  return index >= 0 && (peak(d, island, limit.tier) >= limit.at ||
    line.slice(index + 1).some(t => peak(d, island, t) > 0));
}

// A peak keeps growth paused, but only today's residents can be over target.
export function growthWarnings(d: CompanionData, only?: string | null) {
  return d.islands.flatMap(island => {
    const setup = d.islandSetups?.[island];
    const limit = needLimit(setup?.purpose?.through);
    if ((only && only !== island) || islandPaused(setup) || !limit) return [];
    const line = tierLine(d, island);
    const index = line.indexOf(limit.tier);
    if (index < 0) return [];
    const pop = d.islandPop?.[island] ?? {};
    const tier = line.slice(index).reverse().find(t => (pop[t] || 0) > (t === limit.tier ? limit.at : 0));
    if (!tier) return [];
    return [{ island, current: pop[tier] + " " + POP[tier].lbl,
      target: limit.good + " at " + limit.at + " " + POP[limit.tier].lbl }];
  });
}

// Expeditions apply to the whole save even when local growth has stopped.
export function missedExpeditions(d: CompanionData, only?: string | null) {
  return voyages.flatMap(([tier, at, region, name]) => {
    const action = "Prepare " + name + " expedition";
    if (Object.values(d.islandRegions || {}).includes(region) ||
        d.quests.some(q => q.t.endsWith(": " + action))) return [];
    const island = d.islands.find(n => {
      const setup = d.islandSetups?.[n];
      return (!only || only === n) && !islandPaused(setup) && reachedNeedLimit(d,n) &&
        tierLine(d,n).includes(tier) && peak(d,n,tier) >= at &&
        !setup?.growth?.off?.includes(name) && !setup?.growth?.skip?.includes(tier + "-" + at);
    });
    if (!island) return [];
    const label = region === "ct" ? name + " · Crown Falls" : name;
    const threshold = at + " " + POP[tier].lbl;
    return [{ island, tier, at, action, label, threshold, t: island + ": " + action,
      note: threshold + " · " + label }];
  });
}

function steps(d: CompanionData, island: string, tier: string) {
  const setup = d.islandSetups?.[island];
  const g = setup?.growth;
  const done = (name: string) => d.islandChecks?.[island]?.some(c => c.done && c.t.toLowerCase() === name.toLowerCase());
  const limit = needLimit(setup?.purpose?.through);
  const ceiling = growthCeiling(setup, tier);
  const map = new Map<number, Step>();
  function add(at: number, name: string, action?: string) {
    if (at > ceiling || (limit?.tier === tier && at > limit.at)) return;
    if (setup?.purpose?.output && action && !services.has(name) && !action.endsWith(" expedition")) action = undefined;
    const step = map.get(at) || { at, names: [], actions: [] };
    if (!step.names.includes(name)) step.names.push(name);
    if (action) step.actions.push(action);
    map.set(at, step);
  }
  if (tier==="obreros" && !g?.off?.includes("Airship Hangar")) {
    add(250,"Empire of the Skies · Airship Hangar");
  }
  // Each row pins the building page's revision on the Anno 1800 Wiki.
  // Only single-condition population gates are included. The production
  // ledger owns quantities, so never issue a second construction order.
  for (const [id, at, original] of buildings as [string, number, string, number][]) {
    const name = original === "Clay Collector" ? "Clay Harvester" : original;
    if (id !== tier || g?.off?.includes(original) || g?.off?.includes(name)) continue;
    // Not built here yet, so the to-do is to build it (build 153 wording).
    let action = services.has(name) && !optional.has(name) && !done(name) ? "Build " + name : undefined;
    if (name === "Docklands" && !setup?.full && !done(harbour)) action = "Plan Docklands harbour";
    if (name === "Commuter Pier" && !done(pier)) action = "Plan Commuter Pier connections";
    add(at, name, action);
  }
  for (const [gid, [, category, id, at]] of Object.entries(POP[tier].n)) {
    if (id === tier && at && GOODS[gid]) add(at, GOODS[gid].name + ["", " (happiness)", " (lifestyle)"][category]);
  }
  for (const [id, at, region, name] of voyages) {
    if (tier !== id || g?.off?.includes(name) || Object.values(d.islandRegions || {}).includes(region)) continue;
    add(at, name + " expedition", "Prepare " + name + " expedition");
  }
  if (limit?.tier === tier) add(limit.at, limit.good);
  if (Number.isFinite(ceiling)) add(ceiling, "Population cap");
  if (g?.target?.[tier]) add(g.target[tier], "Personal target");
  return [...map.values()].filter(s => !g?.skip?.includes(tier + "-" + s.at)).sort((a,b) => a.at - b.at);
}

/** Derive unanswered questions from peaks so existing saves catch up too. */
export function buildingChoices(d: CompanionData, game: Game, island: string) {
  const setup = d.islandSetups?.[island];
  if (!GAME_CONTENT[game].populationGoals || islandPaused(setup) || reachedNeedLimit(d, island)) return [];
  const taken = new Set(d.quests.map(q => q.t.trim().toLowerCase()));
  const built = new Set(d.islandChecks?.[island]?.filter(c => c.done).map(c => c.t.trim().toLowerCase()));
  if (built.has("clay collector") || taken.has(island.toLowerCase()+": build clay collector"))
    built.add("clay harvester");
  const line = track(d, island);
  const tiers = line === home ? [...line, "tourists", "scholars"] : [...line];
  const choices = [];
  for (const tier of tiers.reverse()) {
    const reached = peak(d, island, tier);
    if (!reached || !POP[tier]) continue;
    for (const s of steps(d, island, tier).reverse()) {
      if (s.at > reached) continue;
      for (const name of s.names) {
        if (retiredSuggestions.has(name) || !optional.has(name) || built.has(name.toLowerCase()) || (setup?.purpose && !services.has(name))) continue;
        const t = island + ": Build " + name;
        if (taken.has(t.toLowerCase())) continue;
        taken.add(t.toLowerCase());
        const at = s.at + " " + POP[tier].lbl;
        choices.push({ island, name, at, t, note: at + choiceMark + name });
      }
    }
  }
  return choices;
}

/** Services already unlocked, including milestones passed before a save import. */
export function unlockedServices(d: CompanionData, island: string) {
  return track(d, island).flatMap(tier => steps(d, island, tier)
    .filter(s => s.at <= peak(d, island, tier))
    .flatMap(s => s.names.filter(name => services.has(name))));
}

export function populationGoal(d: CompanionData, island: string, includeHeld = false) {
  if (reachedNeedLimit(d, island) || (!includeHeld && d.islandSetups?.[island]?.hold)) return null;
  const line = track(d, island);
  if (!line.length) return null;
  const purpose = d.islandSetups?.[island]?.purpose;
  if (purpose?.output) {
    const plan = productionPlan(d, "anno1800", island);
    const upcoming = (plan?.staff || []).filter(w => w.target > w.have && line.includes(w.tier))
      .map(w => ({ tier: w.tier, at: w.target, names: [`Staff ${describeGoals(purpose)} and supply the workforce`], actions: [] as string[] }));
    const tier = upcoming[0]?.tier || line[0];
    return { upcoming, tier, count: d.islandPop?.[island]?.[tier] || 0 };
  }
  const current = [...line].reverse().find(t => peak(d, island, t)) || line[0];
  const upcoming = line.slice(line.indexOf(current)).flatMap(tier =>
    steps(d, island, tier).filter(s => s.at > peak(d, island, tier)).map(s => ({ ...s, tier })));
  const tier = upcoming[0]?.tier || current;
  return { upcoming, tier, count: d.islandPop?.[island]?.[tier] || 0 };
}

export function advancePopulation(prev: CompanionData, next: CompanionData, game: Game, island: string, tier: string, n: number) {
  if (!GAME_CONTENT[game].populationGoals || !POP[tier]) return next;
  const setup = prev.islandSetups?.[island];
  const g = setup?.growth;
  const before = peak(prev, island, tier);
  const growth = { ...g, peak: { ...g?.peak, [tier]: Math.max(n, before) } };
  const result = { ...next, islandSetups: { ...next.islandSetups, [island]: { ...setup, growth } } };
  const line = track(prev, island);
  if (islandPaused(setup) || n <= before || !(line.includes(tier) ||
      (tierLine(prev, island) === home && !setup?.growth?.cap && ["tourists", "scholars"].includes(tier)))) return result;
  if (reachedNeedLimit(result, island)) {
    const quests = [...syncGrowth(next.quests, result, game, island, false)];
    for (const trip of missedExpeditions(result, island)) {
      if (trip.tier !== tier || trip.at <= before || trip.at > n) continue;
      const k = taskKey("unlock", idOf(result, island), trip.action);
      quests.splice(openEnd(quests), 0, { t: trip.t, note: trip.note, done: false,
        added: Date.now(), sess: next.sessions || 0, ...(k ? { k } : {}) });
    }
    return { ...result, quests };
  }
  const quests = [...next.quests];
  for (const s of steps(prev, island, tier)) {
    if (s.at <= before || s.at > n) continue;
    const note = s.at + " " + POP[tier].lbl + " · " + s.names.join(", ");
    for (const action of s.actions) {
      const t = island + ": " + action;
      const k = taskKey("unlock", idOf(result, island), action);
      if (quests.some(q => (!!k && q.k === k) || q.t.toLowerCase() === t.toLowerCase() ||
          (action.endsWith(" expedition") && q.t.endsWith(": " + action)))) continue;
      const pos = openEnd(quests);
      quests.splice(pos, 0, { t, note, done: false, added: Date.now(), sess: next.sessions || 0, ...(k ? { k } : {}) });
    }
  }
  // The standing "what next" task follows the headcount: reworded when its
  // milestone is passed, and written fresh only when the milestone MOVED —
  // so one you deleted stays deleted until the island actually gets somewhere.
  const moved = growthStep(prev, game, island)?.t !== growthStep(result, game, island)?.t;
  return { ...result, quests: syncGrowth(quests, result, game, island, moved) };
}

// Build 156 — every growing island keeps ONE standing task that says what to
// aim for next: "Island: reach 50 Farmers", with what that opens in its note.
// A new island used to be silent — no residents means no shortfalls and no
// unlocks passed, so neither automatic queue had anything to say, and that is
// exactly when you most want to be told. It is `populationGoal`'s first
// upcoming step, written into the list: reach the number and it rewords
// itself to the next one, while the unlock and build tasks arrive beside it.
// The app finds it by its key (`grow` + the island's id, M14 stage 2b); one
// from before keys by the wording plus this note prefix — a "reach …" task
// you typed yourself is never touched.
export const GROW_NOTE = "Next unlock — ";
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The first local unlock still needs houses. Later targets can wait for move-ins. */
export function firstSettlement(d: CompanionData, island: string, q: Pick<QuestItem, "t" | "note" | "done" | "w" | "deferredAt">) {
  if (!q.note?.startsWith(GROW_NOTE) || q.done || q.w || q.deferredAt != null) return false;
  const setup = d.islandSetups?.[island];
  if (setup?.hold || setup?.purpose?.output || islandPaused(setup)) return false;
  const [tier, ...later] = track(d, island);
  if (!tier || !POP[tier] || later.some(t => peak(d, island, t))) return false;
  const first = steps(d, island, tier)[0];
  return !!first && peak(d, island, tier) < first.at && q.t === `${island}: reach ${first.at} ${POP[tier].lbl}`;
}

/** The island's next milestone as a task, or null: not this game, growth
 *  paused, an industry island, or nothing left to unlock. */
export function growthStep(d: CompanionData, game: Game, island: string): { t: string; note: string } | null {
  if (!GAME_CONTENT[game].populationGoals) return null;
  if (islandPaused(d.islandSetups?.[island])) return null;
  const s = populationGoal(d, island)?.upcoming[0];
  if (!s || !POP[s.tier]) return null;
  const lbl = POP[s.tier].lbl;
  if (d.islandSetups?.[island]?.purpose?.output) return {
    t: `${island}: reach ${s.at} ${lbl}`, note: GROW_NOTE + s.names[0] + ".",
  };
  const empty = !Object.values(d.islandPop?.[island] || {}).some(n => n > 0);
  return {
    t: `${island}: reach ${s.at} ${lbl}`,
    note: `${GROW_NOTE}${s.names.join(", ")}. ${empty ? "Nobody lives here yet. " : ""}Use Add houses under Residents to estimate move-ins, or enter the headcount.`,
  };
}

/** Build 157: an island with NO residents is told its first milestone without
 *  being asked — once (`growth.told`), so a deleted task stays deleted. Build
 *  156 left this to ⟳ Catch up, which nobody presses for one new island. The
 *  provider runs it after every change; it returns `d` itself when there is
 *  nothing to do. Islands off the 👥 Residents card, paused or industry-only
 *  are skipped and NOT marked, so they are told if that changes. */
export function seedGrowth(d: CompanionData, game: Game): CompanionData {
  if (!GAME_CONTENT[game].populationGoals) return d;
  let out = d;
  for (const isle of d.islands || []) {
    const s = out.islandSetups?.[isle];
    if (s?.growth?.told || s?.hidePop) continue;
    if (Object.values(out.islandPop?.[isle] || {}).some(n => n > 0)) continue;
    if (!growthStep(out, game, isle)) continue;
    out = {
      ...out,
      quests: syncGrowth(out.quests || [], out, game, isle, true),
      islandSetups: { ...out.islandSetups, [isle]: { ...s, growth: { ...s?.growth, told: true } } },
    };
  }
  return out;
}

// Keep the standing task and its blockers intact while housing is held.
export function heldGrowth(d: CompanionData, q: QuestItem) {
  if (q.done || (q.k ? keyParts(q.k)?.kind !== "grow" : !q.note?.startsWith(GROW_NOTE))) return false;
  const island = isleOf(d, q, n => new RegExp(`^${esc(n)}:\\s*reach \\d+ .+$`, "i").test(q.t.trim()));
  return !!island && !!d.islandSetups?.[island]?.hold;
}

/** Where the island's open growth task sits in the list, or -1. */
function growthAt(quests: QuestItem[], d: CompanionData, island: string): number {
  const re = new RegExp(`^${esc(island)}:\\s*reach \\d+ .+$`, "i");
  const k = taskKey("grow", idOf(d, island));
  return quests.findIndex(q => !q.done && (q.k ? q.k === k : !!q.note?.startsWith(GROW_NOTE) && re.test(q.t.trim())));
}

/** Bring the island's growth task in line with where the island is now.
 *  `add` = write one if there is none. Pure — returns the list to store. */
export function syncGrowth(quests: QuestItem[], d: CompanionData, game: Game, island: string, add: boolean): QuestItem[] {
  if (d.islandSetups?.[island]?.hold) return quests;
  const want = growthStep(d, game, island);
  const key = (t: string) => t.trim().toLowerCase();
  const i = growthAt(quests, d, island);
  const k = taskKey("grow", idOf(d, island));
  // Nothing left to aim for (capped, paused, no housing): the app's own
  // task goes with it rather than pointing past the cap.
  if (!want) return i < 0 || !GAME_CONTENT[game].populationGoals ? quests : quests.filter((_, j) => j !== i);
  if (i < 0) {
    if (!add || quests.some(q => !q.done && key(q.t) === key(want.t))) return quests;
    const out = [...quests];
    const pos = openEnd(out);
    out.splice(pos, 0, { ...want, done: false, added: Date.now(), sess: d.sessions || 0, ...(k ? { k } : {}) });
    return out;
  }
  const old = quests[i];
  if (old.t === want.t && old.note === want.note) return quests;
  // Anything queued behind this one waits on its ID, so the rewording
  // touches this task alone.
  const out = quests.map((q, j) => (j === i ? withKey({ ...q, ...want }, k) : q));
  // A new milestone is a new task, and new tasks ALWAYS join the END of the
  // open list (build 160, asked for) — it used to keep the old one's place,
  // which put "reach 100" ahead of things you had queued before it. A parked
  // one stays where it is in the waiting block.
  if (key(old.t) === key(want.t) || old.w) return out;
  const [moved] = out.splice(i, 1);
  const pos = openEnd(out);
  out.splice(pos, 0, { ...moved, added: Date.now(), deferredAt: undefined, passed: undefined });
  return out;
}

/** Build 174: what a milestone OPENS comes before the next milestone. Reaching
 *  50 Farmers rewords the standing task to "reach 100 Farmers" inside the
 *  edit, and the ledger's "build 1× Fishery" is written a step later — so it
 *  used to land BELOW the task it should be done before. The store's update
 *  wrapper runs this last: a growth task this edit wrote or reworded goes
 *  back to the end of the open list, behind whatever the same edit queued.
 *  Parked ones are left where they are. */
export function growthLast(prev: CompanionData, next: CompanionData): CompanionData {
  if (prev.quests === next.quests) return next;
  const had = new Set((prev.quests || []).filter(q => !q.done).map(q => q.t.trim().toLowerCase()));
  const fresh = (q: QuestItem) => !q.done && !q.w && !!q.note?.startsWith(GROW_NOTE) && !had.has(q.t.trim().toLowerCase());
  const quests = next.quests || [];
  const last = openEnd(quests) - 1;
  if (!quests.some((q, i) => fresh(q) && i < last)) return next;
  const rest = quests.filter(q => !fresh(q));
  rest.splice(openEnd(rest), 0, ...quests.filter(fresh));
  return { ...next, quests: rest };
}

/** Build 175: the open "Island: Build Trade Union / Town Hall / Arctic Lodge"
 *  tasks earlier builds queued, by text — only the app's own (the unlock note
 *  "150 Workers · …"), never one you typed. The store withdraws them on load. */
export function placedTasks(d: CompanionData): QuestItem[] {
  return (d.quests || []).filter(q => {
    const name = /: Build (.+)$/.exec(q.t.trim())?.[1];
    if (q.done || !name || !/^\d+ [^·]+ · /.test(q.note || "")) return false;
    if (name === "Quay") return /^\d+ [^·]+ · (?:(?:Optional|Planned) building · )?Quay$/.test(q.note!);
    return placed.has(name) && !q.note?.includes(choiceMark) && !q.note?.includes(oldChoice);
  });
}

/** Build 158: ticking "Island: reach 50 Farmers" means you got there, so the
 *  headcount is set to 50 for you — no second trip to the 👥 Residents box —
 *  and that crossing does what typing it would: the next milestone and any
 *  unlock tasks are written. A default, not an override: a headcount already
 *  at or past the number is left alone. Only the app's own task (GROW_NOTE). */
export function reachedGrowth(d: CompanionData, game: Game, task: QuestItem): CompanionData {
  if (!task.note?.startsWith(GROW_NOTE) || !GAME_CONTENT[game].populationGoals) return d;
  const island = isleOf(d, task, n => new RegExp(`^${esc(n)}:\\s*reach \\d+ .+$`, "i").test(task.t.trim()));
  if (!island) return d;
  const m = /reach (\d+) (.+)$/i.exec(task.t.trim());
  const tier = m && Object.keys(POP).find(k => POP[k].lbl.toLowerCase() === m[2].trim().toLowerCase());
  const at = m ? Number(m[1]) : 0;
  if (!tier || !(at > (d.islandPop?.[island]?.[tier] || 0))) return d;
  const islandPop = { ...d.islandPop, [island]: { ...d.islandPop?.[island], [tier]: at } };
  return advancePopulation(d, { ...d, islandPop }, game, island, tier, at);
}

// Build 159 — an island you are emptying. Setting its role to "Dirty industry
// · no housing" already stopped the growth and unlock tasks; what it did not
// do is say so. Now the standing "reach …" task is withdrawn and ONE task
// takes its place while anyone still lives there: "Island: move the residents
// out", its note counting who is left. Type the headcounts down and it ticks
// itself at zero; tick it yourself and the headcounts are cleared for you
// (`leftIsland`) — either way the build tasks for those residents' needs are
// withdrawn by autotasks, as for any drop in demand. Switch the role back and
// it goes, and growth picks up where the island is.
export const LEAVE_NOTE = "No housing here — ";
export const leaveText = (island: string) => `${island}: move the residents out`;
const lower = (t: string) => t.trim().toLowerCase();

/** Bring the island's "move out" task in line with its role and headcount.
 *  `start` = the role just changed, so a missing task may be written. */
export function syncLeave(d: CompanionData, game: Game, island: string, start = false): CompanionData {
  if (!GAME_CONTENT[game].populationGoals) return d;
  let quests = d.quests || [];
  const k = taskKey("leave", idOf(d, island));
  const at = () => quests.findIndex(q => !q.done &&
    (q.k ? q.k === k : !!q.note?.startsWith(LEAVE_NOTE) && lower(q.t) === lower(leaveText(island))));
  if (d.islandSetups?.[island]?.role !== "industry") {
    if (at() < 0 && !start) return d;
    quests = quests.filter((_, j) => j !== at());
    return { ...d, quests: start ? syncGrowth(quests, d, game, island, true) : quests };
  }
  const gi = growthAt(quests, d, island);
  if (gi >= 0) quests = quests.filter((_, j) => j !== gi);
  // Build 162: not before the Commuter Pier stands here. Until then the
  // island needs its own Farmers to run the farms — the plan is "Farmers
  // only, no growth, empty it once people can commute" — so it is left in
  // peace: no growth task, and no move-out task either.
  if (!commutes(d.islandChecks?.[island] || [])) {
    if (at() >= 0) quests = quests.filter((_, j) => j !== at());
    return quests === d.quests ? d : { ...d, quests };
  }
  const left = Object.entries(d.islandPop?.[island] || {}).filter(([, n]) => n > 0);
  const i = at();
  if (!left.length) {
    // Everyone is out: the task is done, at the bottom with the other ticks.
    if (i >= 0) {
      const { t, note, added, sess, k: key, id } = quests[i];
      quests = [...quests.filter((_, j) => j !== i), { t, note, done: true, added, sess, ...(key ? { k: key } : {}), ...(id ? { id } : {}) }];
    }
  } else {
    const note = `${LEAVE_NOTE}the ${d.islandRegions?.[island] === "nw" ? "Commuter Station" : "Commuter Pier"} is built, so workers can come from elsewhere. ${left.map(([t, n]) => `${n} ${POP[t]?.lbl || t}`).join(", ")} still live here. Demolish or move their houses, then set the headcounts to 0 under 👥 Residents — or tick this and they are cleared for you.`;
    if (i >= 0) quests = quests.map((q, j) => (j === i ? { ...q, note } : q));
    else if (start) {
      const pos = openEnd(quests);
      quests = [...quests];
      quests.splice(pos, 0, { t: leaveText(island), note, done: false, added: Date.now(), sess: d.sessions || 0, ...(k ? { k } : {}) });
    }
  }
  return quests === d.quests ? d : { ...d, quests };
}

/** The Commuter Pier going up (or coming down) on a no-housing island is the
 *  moment its move-out task appears (or is withdrawn). Run after every edit;
 *  hands back `next` itself when no such island's pier changed. */
export function pierChanged(prev: CompanionData, next: CompanionData, game: Game): CompanionData {
  if (prev.islandChecks === next.islandChecks) return next;
  let out = next;
  for (const isle of next.islands || []) {
    if (next.islandSetups?.[isle]?.role !== "industry") continue;
    if (commutes(prev.islandChecks?.[isle] || []) === commutes(next.islandChecks?.[isle] || [])) continue;
    out = syncLeave(out, game, isle, true);
  }
  return out;
}

/** Ticking the "move out" task clears the island's headcounts. */
export function leftIsland(d: CompanionData, game: Game, task: QuestItem): CompanionData {
  if (!task.note?.startsWith(LEAVE_NOTE) || !GAME_CONTENT[game].populationGoals) return d;
  const island = isleOf(d, task, n => lower(leaveText(n)) === lower(task.t));
  if (!island || !d.islandPop?.[island]) return d;
  const islandPop = { ...d.islandPop };
  delete islandPop[island];
  return { ...d, islandPop };
}

// Check-ins are player-created reminders. Keep the old marker for migration.
export const CHECK_IN = "check back in";
export const checkInText = (island: string) => `${island}: ${CHECK_IN}`;
export const CHECK_IN_NOTE = "Everything queued for this island is done — look it over, or mark it 💤 asleep on its card.";

/** Catch-up's share: the growth task an island should have and doesn't.
 *  Islands left off the 👥 Residents card are ones you aren't growing. */
export function missingGrowth(d: CompanionData, game: Game, island: string): { t: string; note: string; k?: string } | null {
  if (d.islandSetups?.[island]?.hidePop || growthAt(d.quests || [], d, island) >= 0) return null;
  const want = growthStep(d, game, island);
  const k = taskKey("grow", idOf(d, island));
  return want && !(d.quests || []).some(q => !q.done && q.t.trim().toLowerCase() === want.t.toLowerCase())
    ? { ...want, ...(k ? { k } : {}) } : null;
}

/** Build 154 catch-up: the unlock to-dos an island has ALREADY passed and has
 *  no task for — the same actions `advancePopulation` would have queued had
 *  the app been watching when the headcount crossed them. Pure: the store's
 *  `catchUp` adds them. A task that exists in any state (open, parked, ticked)
 *  counts as "there", and a paused island is left alone. */
export function passedUnlocks(d: CompanionData, game: Game, island: string): { t: string; note: string; k?: string }[] {
  if (!GAME_CONTENT[game].populationGoals) return [];
  if (islandPaused(d.islandSetups?.[island]) || reachedNeedLimit(d, island)) return [];
  const line = track(d, island);
  const tiers = line === home ? [...line, "tourists", "scholars"] : line;
  // (A capped line is a slice, so never `home` itself: no tourists/scholars.)
  const out: { t: string; note: string; k?: string }[] = [];
  const taken = (t: string, action: string, k?: string) =>
    (!!k && d.quests.some(q => q.k === k)) ||
    [...d.quests.map(q => q.t), ...out.map(o => o.t)].some(x => x.toLowerCase() === t.toLowerCase() ||
      (action.endsWith(" expedition") && x.endsWith(": " + action)));
  for (const tier of tiers) {
    if (!POP[tier]) continue;
    const reached = peak(d, island, tier);
    if (!reached) continue;
    for (const s of steps(d, island, tier)) {
      if (s.at > reached) continue;
      const note = s.at + " " + POP[tier].lbl + " · " + s.names.join(", ");
      for (const action of s.actions) {
        const t = island + ": " + action;
        const k = taskKey("unlock", idOf(d, island), action);
        if (!taken(t, action, k)) out.push({ t, note, ...(k ? { k } : {}) });
      }
    }
  }
  return out;
}
