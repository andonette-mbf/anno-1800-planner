import { buildSteps, settledLedgers } from "./autotasks";
import { DATASETS, DEFAULT_BAND } from "./dataset";
import { houseCapacity117, popSources117, TIER_ORDER_117 } from "./data117";
import type { Game } from "./games";
import { islandPaused } from "./islandSetup";
import { forecastTiers } from "./lookAhead";
import { GOODS } from "./data";
import { GROW_NOTE, populationGoal, unlockedServices } from "./progression";
import type { CompanionData, QuestItem } from "./store";
import { islandWorkforce, poolWorkforce } from "./workforce";

export type Objective = {
  id: string;
  title: string;
  names: string[];
  targets: Record<string, number>;
  band: number;
  reason: string;
};

const goods = new Set(Object.values(GOODS).map(g => g.name));
function unlockTitle(names: string[]) {
  if (names[0]?.startsWith("Staff ")) return names[0];
  const rank = (n: string) => goods.has(n.replace(/ \(.*\)$/, "")) ? 0 :
    n.endsWith(" expedition") || n === "Steelworks" || n === "Docklands" ? 1 : 2;
  const short = [...names].sort((a,b) => rank(a)-rank(b)).slice(0, 3).join(", ");
  return "Unlock " + short + (names.length > 3 ? " +" + (names.length - 3) + " more" : "");
}

// Keep the stored text intact for renamed tasks, blockers and completion.
export function growthTitle(q: Pick<QuestItem,"note">, title: string) {
  if (!q.note?.startsWith(GROW_NOTE) || !/^reach \d+ /i.test(title)) return title;
  const summary = q.note.slice(GROW_NOTE.length).split(". ")[0].replace(/\.$/, "");
  return unlockTitle(summary.split(", ")) + " · " + title;
}

export function objectives(d: CompanionData, game: Game, island: string): Objective[] {
  if (islandPaused(d.islandSetups[island])) return [];
  const tiers = forecastTiers(d, game, island);
  const live = d.islandPop[island] || {};
  const band = d.popCfg?.band ?? DEFAULT_BAND;
  if (game === "anno1800") {
    return (populationGoal(d, island)?.upcoming || []).flatMap(s => {
      const t = tiers.find(t => t.id === s.tier);
      if (!t || s.at > t.max) return [];
      const goal = d.islandSetups[island]?.purpose?.output;
      return [{ id: s.tier + "-" + s.at, title: goal ? `Supply ${goal.good} · ${goal.tpm} t/min` : unlockTitle(s.names),
        names: s.names, targets: { [s.tier]: s.at }, band,
        reason: `Needs ${s.at} ${t.label} · ${Math.max(0,s.at-(live[s.tier] || 0))} more` }];
    });
  }
  if (game !== "anno117") return [];
  const result: Objective[] = [];
  const occupied = tiers.filter(t => live[t.id] > 0);
  const labels = DATASETS[game].catLabels;
  if (occupied.length) for (let b = band + 1; b <= 3; b++) {
    const names = [...new Set(occupied.flatMap(t => popSources117(t.id)
      .filter(s => s.kind !== "wonder" && s.cat === b).map(s => s.lbl)))];
    if (names.length) result.push({ id: "band-" + b, title: "Supply " + labels[b][0] + " needs",
      names, targets: {}, band: b, reason: "For the residents here now, including goods that add no residents." });
  }
  for (const t of tiers.sort((a,b) => TIER_ORDER_117[a.id] - TIER_ORDER_117[b.id])) {
    if (live[t.id]) continue;
    const n = houseCapacity117(t.id, band);
    if (!n) continue;
    result.push({ id: t.id, title: "Provide for " + t.label,
      names: popSources117(t.id).filter(s => s.kind !== "wonder" && s.cat <= band).map(s => s.lbl),
      targets: { [t.id]: n }, band,
      reason: `Preview one fully supplied house at ${labels[band][0]} supply. Check promotion requirements in game.` });
  }
  return result;
}

export function currentWork(d: CompanionData, game: Game, island: string) {
  const items = d.islandChecks[island] || [];
  const live = d.islandPop[island] || {};
  const staff = poolWorkforce(d, island, game)?.rows || islandWorkforce(items, live, d.islandRegions[island], game);
  const gaps = (settledLedgers(d, game)[island] || []).filter(r => !r.traded && r.net < -1e-9)
    .sort((a,b) => Number(!!b.res) - Number(!!a.res) || a.net - b.net);
  const steps = Object.entries(buildSteps(d, game)[island] || {});
  const built = new Set(items.filter(c => c.done && !c.off).map(c => c.t.trim().toLowerCase()));
  const services = game === "anno1800" ? [...new Set(unlockedServices(d, island))]
    .filter(name => !built.has(name.toLowerCase())) : game === "anno117" ? [...new Set(Object.keys(live).flatMap(id =>
    live[id] > 0 ? popSources117(id).filter(s => s.kind !== "good" &&
      s.cat <= (d.popCfg?.band ?? DEFAULT_BAND) && !built.has(s.lbl.toLowerCase())).map(s => s.lbl) : []))] : [];
  return { gaps, steps, staff: staff.filter(w => w.need > w.have), services };
}

// Empire-wide discovery, separate from deficit planning. Regional twins
// count once. Buying a good keeps it available without a local factory.
export function supplyCoverage(d: CompanionData, game: Game) {
  const ds = DATASETS[game];
  const goods = new Map<string,Set<string>>();
  for (const g of Object.values(ds.goods)) {
    if (!g.building || !g.rate) continue;
    const sources = goods.get(g.name) || new Set<string>();
    for (const [key, region] of Object.entries(ds.regions)) {
      const id = Number(key);
      if (game === "anno1800" && g.region !== id) continue;
      const state = { game, regionFilter: id, coalTime: 30, lifestyle: false, pop: {} };
      for (const recipe of ds.recipes(state, g.id))
        if (recipe.rate > 0) sources.add(region + " · " + recipe.building);
    }
    if (sources.size) goods.set(g.name, sources);
  }
  const covered = new Set<string>();
  for (const rows of Object.values(settledLedgers(d,game,true))) {
    for (const r of rows) if (r.produced > 1e-9 || r.traded) covered.add(r.name);
  }
  for (const name of d.islands)
    for (const good of d.islandTrade?.[name] || []) covered.add(good);
  const missing = [...goods].filter(([name]) => !covered.has(name))
    .sort(([a],[b]) => a.localeCompare(b));
  return { total: goods.size, missing };
}
