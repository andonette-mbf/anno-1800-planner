import type { CompanionData } from "./store";
import type { Game } from "./games";
import { estimatePop } from "./headcount";
import { growthLines } from "./productionPlan";
import { advancePopulation, syncLeave } from "./progression";
import { settledLedgers } from "./settlement";

// Emergency services change neither household occupancy nor goods supply.
// Recording one must not replace a corrected headcount with an estimate.
const emergency = new Set(["police station", "fire station", "hospital"]);
function supplyChanged(before: CompanionData, after: CompanionData, island: string) {
  if (before.islandChecks[island] === after.islandChecks[island]) return false;
  const relevant = (d: CompanionData) => (d.islandChecks[island] || [])
    .filter(c => !emergency.has(c.t.trim().toLowerCase()));
  const a = relevant(before), b = relevant(after);
  return a.length !== b.length || a.some((c, i) => c !== b[i]);
}

// Reprice ordinary homes when supply changes. Never copy the reduced output
// of understaffed buildings back into workforce: that would compound a shortage.
export function autoPopulation(before: CompanionData, edited: CompanionData, game: Game) {
  if (game !== "anno1800" || before === edited) return edited;
  const routes = before.islandLinks !== edited.islandLinks || before.ships !== edited.ships;
  const changedSupply = new Set(before.islandChecks === edited.islandChecks ? [] :
    edited.islands.filter(island => supplyChanged(before, edited, island)));
  const network = routes || (changedSupply.size &&
    (edited.islandLinks.length || edited.ships.some(s => s.from && s.to)));
  if (!network && before.islandChecks === edited.islandChecks && before.islandTrade === edited.islandTrade &&
      before.popCfg === edited.popCfg && before.islandSetups === edited.islandSetups) return edited;
  const homes = edited.islands.flatMap(island => {
    const setup = edited.islandSetups[island];
    const line = growthLines[edited.islandRegions[island] || "ow"] || [];
    const old = before.islandSetups[island];
    if (!setup?.houses || !old || setup.id !== old.id) return [];
    const supply = network || changedSupply.has(island) ||
      before.islandTrade?.[island] !== edited.islandTrade?.[island] || before.popCfg !== edited.popCfg;
    const built = (edited.islandChecks[island] || []).filter(c => c.done && !c.off).map(c => c.t);
    return Object.entries(setup.houses).flatMap(([tier, count]) => {
      const index = line.indexOf(tier);
      if (index < 0 || !count || setup.quarters?.[tier]) return [];
      const changed = old.houses?.[tier] !== count;
      // Explicit additions already price the destination and any source in
      // one edit, including any average the player supplied.
      if (!supply && (!changed || edited.islandPop !== before.islandPop)) return [];
      return [{ island, tier, count, built, inherited: line[index - 1] }];
    });
  });
  if (!homes.length) return edited;

  // A newly supplied good can open the next need. Resolve the small chain
  // before writing any milestones, so intermediate estimates never add tasks.
  let forecast = edited;
  for (let pass = 0; pass < 8; pass++) {
    const ledgers = settledLedgers(forecast, game, true);
    const islandPop = { ...forecast.islandPop };
    let changed = false;
    for (const { island, tier, count, built, inherited } of homes) {
      const rows = ledgers[island]?.filter(r => r.consumers?.some(c => c.tier === tier)) || [];
      const estimate = estimatePop(game, tier, count, rows, built, inherited);
      if (!estimate || !estimate.target || estimate.target === islandPop[island]?.[tier]) continue;
      islandPop[island] = { ...islandPop[island], [tier]: estimate.target };
      changed = true;
    }
    if (!changed) break;
    forecast = { ...forecast, islandPop };
  }

  let result = edited;
  for (const { island, tier } of homes) {
    const n = forecast.islandPop[island]?.[tier];
    if (!n || n === result.islandPop[island]?.[tier]) continue;
    const setup = result.islandSetups[island];
    const marked = { ...result, islandSetups: { ...result.islandSetups, [island]: {
      ...setup, estimatedPop: { ...setup.estimatedPop, [tier]: n },
    } } };
    const islandPop = { ...marked.islandPop, [island]: { ...marked.islandPop[island], [tier]: n } };
    result = syncLeave(advancePopulation(marked, { ...marked, islandPop }, game, island, tier, n), game, island);
  }
  return result;
}
