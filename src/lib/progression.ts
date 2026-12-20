import type { CompanionData } from "./store";
import { GAME_CONTENT, type Game } from "./games";
import { GOODS, POP } from "./data";
import { harbour, pier } from "./islandSetup";
import buildings from "./unlocks-1800.json";

const home = ["farmers", "workers", "artisans", "engineers", "investors"];
const lines: Record<string, string[]> = {
  ow: home, ct: home, nw: ["jornaleros", "obreros", "artista"],
  ar: ["explorers", "technicians"], en: ["shepherds", "elders"],
};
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
type Step = { at: number; names: string[]; actions: string[] };
function track(d: CompanionData, island: string) {
  const role = d.islandSetups?.[island]?.role;
  const line = lines[d.islandRegions?.[island] || "ow"] || [];
  if (role === "industry") return [];
  if (role === "workforce" && line === home) return home.slice(0, 2);
  return line;
}
function peak(d: CompanionData, island: string, tier: string) {
  return Math.max(d.islandPop?.[island]?.[tier] || 0, d.islandSetups?.[island]?.growth?.peak?.[tier] || 0);
}

function steps(d: CompanionData, island: string, tier: string) {
  const setup = d.islandSetups?.[island];
  const g = setup?.growth;
  const done = (name: string) => d.islandChecks?.[island]?.some(c => c.done && c.t.toLowerCase() === name.toLowerCase());
  const map = new Map<number, Step>();
  function add(at: number, name: string, action?: string) {
    const step = map.get(at) || { at, names: [], actions: [] };
    if (!step.names.includes(name)) step.names.push(name);
    if (action) step.actions.push(action);
    map.set(at, step);
  }
  // Each row pins the building page's revision on the Anno 1800 Wiki.
  // Only single-condition population gates are included. The production
  // ledger owns quantities, so never issue a second construction order.
  for (const [id, at, name] of buildings as [string, number, string, number][]) {
    if (id !== tier || g?.off?.includes(name)) continue;
    // Not built here yet, so the to-do is to build it (build 153 wording).
    let action = services.has(name) && !done(name) ? "Build " + name : undefined;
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
  if (g?.target?.[tier]) add(g.target[tier], "Personal target");
  return [...map.values()].filter(s => !g?.skip?.includes(tier + "-" + s.at)).sort((a,b) => a.at - b.at);
}

export function populationGoal(d: CompanionData, island: string) {
  const line = track(d, island);
  if (!line.length) return null;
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
  if (g?.paused || n <= before || !(line.includes(tier) ||
      (line === home && ["tourists", "scholars"].includes(tier)))) return result;
  const quests = [...next.quests];
  for (const s of steps(prev, island, tier)) {
    if (s.at <= before || s.at > n) continue;
    const note = s.at + " " + POP[tier].lbl + " · " + s.names.join(", ");
    for (const action of s.actions) {
      const t = island + ": " + action;
      if (quests.some(q => q.t.toLowerCase() === t.toLowerCase() ||
          (action.endsWith(" expedition") && q.t.endsWith(": " + action)))) continue;
      const pos = quests.findIndex(q => q.w || q.done);
      quests.splice(pos < 0 ? quests.length : pos, 0, { t, note, done: false, added: Date.now(), sess: next.sessions || 0 });
    }
  }
  return { ...result, quests };
}

/** Build 154 catch-up: the unlock to-dos an island has ALREADY passed and has
 *  no task for — the same actions `advancePopulation` would have queued had
 *  the app been watching when the headcount crossed them. Pure: the store's
 *  `catchUp` adds them. A task that exists in any state (open, parked, ticked)
 *  counts as "there", and a paused island is left alone. */
export function passedUnlocks(d: CompanionData, game: Game, island: string): { t: string; note: string }[] {
  if (!GAME_CONTENT[game].populationGoals) return [];
  if (d.islandSetups?.[island]?.growth?.paused) return [];
  const line = track(d, island);
  const tiers = line === home ? [...line, "tourists", "scholars"] : line;
  const out: { t: string; note: string }[] = [];
  const taken = (t: string, action: string) =>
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
        if (!taken(t, action)) out.push({ t, note });
      }
    }
  }
  return out;
}
