import { DATASETS, DEFAULT_BAND } from "./dataset";
import { growthSources } from "./rome";
import { TIER_ORDER_117 } from "./data117";
import type { Game } from "./games";
import { exportGoals, islandPaused } from "./islandSetup";
import { forecastTiers } from "./projection";
import { GOODS } from "./data";
import { GROW_NOTE, populationGoal } from "./progression";
import type { CompanionData, QuestItem } from "./store";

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
  const goal = title.replace(/^reach /i, "Reach ").replace(/^Reach 1 Workers$/, "Reach 1 Worker");
  const result = unlockTitle(summary.split(", "));
  return goal + (result.startsWith("Unlock ") ? " to unlock " + result.slice(7) : " · " + result);
}

export function objectives(d: CompanionData, game: Game, island: string): Objective[] {
  if (islandPaused(d.islandSetups[island])) return [];
  const tiers = forecastTiers(d, game, island);
  const live = d.islandPop[island] || {};
  const band = d.popCfg?.band ?? DEFAULT_BAND;
  if (game === "anno1800") {
    const setup = d.islandSetups[island];
    // Honour a project explicitly selected before Hold, without proposing the next one.
    const upcoming = populationGoal(d, island, !!setup?.prepare)?.upcoming || [];
    return upcoming.flatMap((s, index) => {
      if (setup?.hold && (index !== 0 || setup.prepare !== s.tier + "-" + s.at)) return [];
      const t = tiers.find(t => t.id === s.tier);
      if (!t || s.at > t.max) return [];
      const goal = d.islandSetups[island]?.purpose?.output;
      return [{ id: s.tier + "-" + s.at, title: goal ? exportGoals(setup.purpose).map(o => `Supply ${o.good} · ${o.tpm} t/min`).join(" · ") : unlockTitle(s.names),
        names: s.names, targets: { [s.tier]: s.at }, band,
        reason: `Needs ${s.at} ${t.label} · ${Math.max(0,s.at-(live[s.tier] || 0))} more` }];
    });
  }
  if (game !== "anno117") return [];
  const result: Objective[] = [];
  const occupied = tiers.filter(t => live[t.id] > 0);
  const labels = DATASETS[game].catLabels;
  if (occupied.length) for (let b = band + 1; b <= 3; b++) {
    const names = [...new Set(occupied.flatMap(t => growthSources(t.id,d.popCfg?.romePacks??0)
      .filter(s => s.cat === b).map(s => s.lbl)))];
    if (names.length) result.push({ id: "band-" + b, title: "Supply " + labels[b][0] + " needs",
      names, targets: {}, band: b, reason: "For the residents here now, including goods that add no residents." });
  }
  for (const t of tiers.sort((a,b) => TIER_ORDER_117[a.id] - TIER_ORDER_117[b.id])) {
    if (live[t.id]) continue;
    const n = growthSources(t.id,d.popCfg?.romePacks??0).reduce((sum,s)=>sum+(s.cat<=band?s.pop:0),0);
    if (!n) continue;
    result.push({ id: t.id, title: "Provide for " + t.label,
      names: growthSources(t.id,d.popCfg?.romePacks??0).filter(s => s.cat <= band).map(s => s.lbl),
      targets: { [t.id]: n }, band,
      reason: `Preview one fully supplied house at ${labels[band][0]} supply. Check promotion requirements in game.` });
  }
  return result;
}
