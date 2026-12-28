import { BUILD_TASK_NOTE, buildSteps, settledLedgers, taskBuilding, taskIsle } from "./autotasks";
import { estimatePop } from "./headcount";
import { GROW_NOTE, unlockWhy } from "./progression";
import type { LedgerRow } from "./ledger";
import type { CompanionData, QuestItem } from "./store";

// The promotion gates on the way to Engineers. Only recognise generated
// tasks. A personal reminder mentioning a School stays where it was put.
export function promotionStep(q: QuestItem) {
  if (q.note?.startsWith(GROW_NOTE)) {
    if (/: reach 750 Workers$/.test(q.t)) return "workers";
    if (/: reach \d+ Artisans$/.test(q.t)) return "artisans";
    if (/: reach 1 Engineers$/.test(q.t)) return "engineers";
  }
  if (/: Build (School|University)$/.test(q.t) && unlockWhy(q)) return "service";
}

export function readyPromotion(d: CompanionData, q: QuestItem, island: string, rows: LedgerRow[]) {
  const step = promotionStep(q);
  if (!step || q.w || q.done) return false;
  if (step === "service") return true;
  if (d.islandSetups?.[island]?.purpose?.output || d.islandPop?.[island]?.engineers) return false;
  const source = step === "engineers" ? "artisans" : step === "artisans" ? "workers" : "farmers";
  if (!d.islandPop?.[island]?.[source]) return false;
  const built = (d.islandChecks?.[island] || []).filter(c => c.done && !c.off).map(c => c.t);
  return estimatePop("anno1800", source, 1, rows, built)?.short.length === 0;
}

// Move a newly available step once. Subsequent edits leave manual moves
// alone, and no task waiting on another task is pulled back into play.
export function promotionOrder(prev: CompanionData, next: CompanionData) {
  if (prev === next) return next;
  let quests = next.quests;
  for (const q of next.quests) {
    if (q.done || q.w || !promotionStep(q)) continue;
    const island = taskIsle(next, q);
    if (!island || !readyPromotion(next, q, island, settledLedgers(next, "anno1800")[island] || [])) continue;
    const before = prev.quests.find(old => !old.done && old.t === q.t);
    if (before && (before.w || readyPromotion(prev, before, island, settledLedgers(prev, "anno1800")[island] || []))) continue;
    const steps = buildSteps(next, "anno1800")[island];
    const at = quests.findIndex(other => {
      if (other.done || other.w || other.note !== BUILD_TASK_NOTE || taskIsle(next, other) !== island) return false;
      const priority = steps?.[taskBuilding(other.t) || ""]?.priority;
      return priority === 1 || priority === 2;
    });
    const from = quests.indexOf(q);
    if (at < 0 || from < at) continue;
    if (quests === next.quests) quests = quests.slice();
    quests.splice(from, 1);
    quests.splice(at, 0, q);
  }
  return quests === next.quests ? next : { ...next, quests };
}
