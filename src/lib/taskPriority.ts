import { BUILD_TASK_NOTE, buildSteps, settledLedgers, taskBuilding, taskIsle } from "./autotasks";
import { GOODS, POP } from "./data";
import influx from "./influx-1800.json";
import { influxFor, estimatePop } from "./headcount";
import { aboveCap, heldGrowth, GROW_NOTE, tierLine, unlockWhy } from "./progression";
import { islandPaused } from "./islandSetup";
import { localWorkforce, poolWorkforce } from "./workforce";
import type { LedgerRow } from "./ledger";
import type { CompanionData, QuestItem } from "./store";

// Match generated tasks only. A personal reminder keeps its saved position.
const basicServices = new Set(influx.rows.filter(r => r[2] === "basic" && !r[4]).map(r => r[1]));
basicServices.add("Oil Power Plant");
basicServices.add("Power Station");
const happyServices = new Set(["Pub", "Church", "Variety Theatre", "Bank", "Members Club", "Chapel",
  "Boxing Arena", "Musicians' Court", "Monastery", "Mezcal Bar", "Samba School", "Cinema"]);

function serviceName(q: QuestItem) {
  const name = /: Build (.+)$/.exec(q.t)?.[1];
  return name && unlockWhy(q) ? name : undefined;
}

export function serviceNeed(q: QuestItem, data: CompanionData, island: string) {
  const name = serviceName(q);
  if (!name) return;
  if (name === "Variety Theatre" && !data.islandPop?.[island]?.tourists) return 1;
  if (basicServices.has(name)) return 0;
  if (happyServices.has(name)) return 1;
}

// A service can be basic for one tier and optional for another.
export function serviceCategory(q: QuestItem, data: CompanionData, island: string) {
  const name = serviceName(q);
  if (!name) return;
  const active = influx.rows.filter(r=>r[1]===name && !r[4] && data.islandPop?.[island]?.[String(r[0])]>0);
  if (active.some(r=>r[2]==="basic")) return 0;
  if (active.some(r=>r[2]==="lifestyle")) return 2;
  return serviceNeed(q,data,island);
}

export function promotionStep(q: QuestItem) {
  if (q.note?.startsWith(GROW_NOTE)) {
    const match = /: reach (\d+) (.+)$/.exec(q.t);
    if (!match) return;
    const tier = Object.keys(POP).find(t => POP[t].lbl === match[2]);
    if (!tier) return;
    // First house in a new tier, or a milestone opening a basic service.
    if (Number(match[1]) === 1 || q.note.slice(GROW_NOTE.length).split(". ")[0].replace(/\.$/, "")
      .split(", ").some(name => basicServices.has(name))) return tier;
  }
  const name = serviceName(q);
  if (name && basicServices.has(name)) return "service";
}

export function readyPromotion(d: CompanionData, q: QuestItem, island: string, rows: LedgerRow[]) {
  if (q.w || q.done) return false;
  if (serviceNeed(q, d, island) === 0) return true;
  const step = promotionStep(q);
  if (!step || step === "service" || d.islandSetups?.[island]?.purpose?.output) return false;
  const line = tierLine(d, island);
  const source = line[line.indexOf(step) - 1];
  if (!source || !d.islandPop?.[island]?.[source]) return false;
  const built = (d.islandChecks?.[island] || []).filter(c => c.done && !c.off).map(c => c.t);
  return estimatePop("anno1800", source, 1, rows, built)?.short.length === 0;
}

// Ledger categories describe a good across the entire game. Use the tiers
// actually consuming it here (e.g. Rum is a lifestyle good for Workers).
const categories = new Map(Object.entries(POP).map(([tier, pop]) =>
  [tier, new Map(Object.entries(pop.n).map(([id, need]) => [GOODS[id]?.name, need[1]]))]));

export function queuedAt(q: QuestItem) {
  // Automatically generated siblings can be stamped milliseconds apart.
  // An explicit deferral always goes behind that whole set.
  return q.deferredAt ?? (q.added > 0 ? 1 + Math.floor(q.added / 1000) * 1000 : 0);
}

// Count completions, never renders, incoming sync snapshots or new unlocks.
// A changed quantity is the same job. A new growth target starts afresh.
export function recordPasses(before: CompanionData, after: CompanionData) {
  if (before.quests === after.quests) return after;
  const old = new Map(before.quests.filter(q => q.id && !q.done && !q.w).map(q => [q.id, q]));
  const completed = after.quests.filter(q => q.done && old.has(q.id)).map(q => queuedAt(old.get(q.id)!));
  if (!completed.length) return after;
  const steps = buildSteps(before, "anno1800");
  let changed = false;
  const quests = after.quests.map(q => {
    const prev = old.get(q.id);
    if (!prev || q.w || q.done || !queuedAt(prev) || queuedAt(q) !== queuedAt(prev) || heldGrowth(before, prev)) return q;
    const name = taskIsle(before, prev);
    if (name && (islandPaused(before.islandSetups?.[name]) ||
      aboveCap(before, name, prev, steps[name]?.[taskBuilding(prev.t) ?? ""]?.root))) return q;
    const passes = completed.filter(time => time > queuedAt(prev)).length;
    if (!passes) return q;
    changed = true;
    return { ...q, passed: (q.passed ?? 0) + passes };
  });
  return changed ? { ...after, quests } : after;
}

// Give repeatedly skipped work a head start without backdating the task.
// The real timestamp still determines which completions count as overtakes.
const minutesPerPass = 1.5; // One typical task takes 1–2 minutes.
export function priorityTime(since: number, passed: number) {
  return since > 0 ? since - passed * minutesPerPass * 60_000 : Infinity;
}

export function queueHistory(q: QuestItem) {
  return q.passed ? `${q.passed} newer ${q.passed === 1 ? "task finished" : "tasks finished"} ahead of this one. Counts as ${q.passed * minutesPerPass} extra minutes waiting.` : null;
}

// Between ready upgrades (0.5) and a new happiness supply (1).
export const EXISTING_HAPPINESS = 0.75;
export const PLANNED_FACTORY = 0.8;
export const NEW_TIER_SUPPLY = 0.9;

export function supplyPriorities(steps: ReturnType<typeof buildSteps>, ledgers: Ledgers, data?: CompanionData) {
  const priorities = new Map<string, { rank: number; root: string; level: number; cat: number }>();
  const share = coverage(ledgers);
  // Follow only active, under-supplied recipes. A newly built factory
  // can be starved before its first delivery is recorded in servedNeeds.
  const blocked = new Map<string, { root: string; level: number }>();
  const traced = new Map<string, number>();
  function trace(island: string, good: string, root: string, level: number, ingredient = false) {
    const id = key(island, good);
    const row = ledgers[island]?.find(r => r.name === good);
    if (!row || row.traded || share(island, good) >= 1 - 1e-9) return;
    const seen = ingredient ? blocked.get(id)?.level : traced.get(id);
    if (seen != null && seen <= level) return;
    if (ingredient) {
      blocked.set(id, { root, level });
    } else traced.set(id, level);
    for (const input of row.inputs || []) trace(island, input, root, level, true);
    for (const imp of row.imp || [])
      if (imp.tpm > 0) trace(imp.from, good, root, level, ingredient);
  }
  for (const [island, rows] of Object.entries(ledgers)) {
    const inputs = new Map<string, Set<string>>();
    const link = (output: string, input: string) => {
      if (!inputs.has(output)) inputs.set(output, new Set());
      inputs.get(output)!.add(input);
    };
    for (const step of Object.values(steps[island] || {}))
      for (const product of step.forGoods || []) link(product, step.good);
    // A fully supplied bakery must not lend its priority to grain reserved
    // solely for a new malthouse. Follow running factories only as far as
    // an actual input shortage, even if the final factory is fully built.
    const short = new Set(rows.filter(r => !r.traded && r.net < -1e-9).map(r => r.name));
    const consumers = new Map<string, string[]>();
    for (const row of rows) {
      // A small input gap can leave enough output to meet all demand.
      // Only pass urgency upstream when that output is actually at risk.
      if (row.used > 0 && share(island, row.name) >= 1 - 1e-9) continue;
      for (const input of row.inputs || [])
        consumers.set(input, [...(consumers.get(input) || []), row.name]);
    }
    for (const input of short) for (const output of consumers.get(input) || []) {
      link(output, input);
      short.add(output);
    }
    const tiers = data ? tierLine(data, island) : [];
    const needs = rows.filter(row => row.res && !row.traded).map(row => {
      const users = (row.consumers || []).filter(c => c.tpm > 0);
      const active = users.flatMap(c => categories.get(c.tier)?.get(row.name) ?? []);
      const cat = active.length ? Math.min(...active) : row.cat;
      const levels = users.filter(c => categories.get(c.tier)?.get(row.name) === cat)
        .map(c => tiers.indexOf(c.tier));
      return { row, cat, levels };
    });
    // A new tier shouldn't repeatedly displace a shortage in an established
    // lower-tier income chain. Same-tier basics and repairs keep precedence.
    const income = needs.filter(({row,cat}) => cat === 1 && row.produced > 0 && short.has(row.name))
      .map(n => Math.max(...n.levels)).filter(level => level >= 0);
    for (const {row,cat,levels} of needs) {
      if (cat === undefined) continue;
      // Existing output includes deliveries. An input alone (e.g. a hop
      // farm) is not evidence that residents already receive the final good.
      const expansion = cat === 0 && !row.produced && levels.length > 0 &&
        income.some(level => Math.min(...levels) > level);
      const rank = expansion ? NEW_TIER_SUPPLY : cat === 1 && row.produced > 0 ? EXISTING_HAPPINESS : cat;
      // Cover the lower tier that supplies upgradeable houses before a
      // higher tier's equally urgent basic need. Shared inputs inherit it.
      const level = rank === 0 && levels.length ? Math.min(...levels) : 0;
      if (cat === 0) trace(island, row.name, row.name, level);
      const chain = new Set([row.name]);
      for (const good of chain) {
        const id = key(island, good);
        const prior = priorities.get(id);
        if (prior && (prior.rank < rank || (prior.rank === rank && prior.level <= level))) continue;
        priorities.set(id, {rank, root: row.name, level, cat});
        for (const input of inputs.get(good) || []) chain.add(input);
      }
    }
  }
  return (island: string, good: string) => {
    const id = key(island, good);
    const input = blocked.get(id);
    return input ? { ...input, rank: 0, cat: 0, blocked: true }
      : priorities.has(id) ? { ...priorities.get(id)!, blocked: false } : undefined;
  };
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

// Trace usable output through running factories and imports. A short input
// only matters when the remaining capacity cannot cover actual consumption.
type Ledgers = Record<string, LedgerRow[]>;
const key = (island: string, good: string) => JSON.stringify([island, good]);
function coverage(ledgers: Ledgers) {
  const cache = new Map<string, number>();
  const visiting = new Set<string>();
  function share(island: string, name: string): number {
    const k = key(island, name);
    const found = cache.get(k);
    if (found !== undefined) return found;
    const row = ledgers[island]?.find(r => r.name === name);
    if (!row || row.traded || visiting.has(k)) return 1;
    visiting.add(k);
    let local = row.produced, imports = 0;
    for (const imp of row.imp || []) {
      local -= imp.tpm;
      imports += imp.tpm * share(imp.from, name);
    }
    const factor = Math.min(1, ...(row.inputs || []).map(input => share(island, input)));
    const available = Math.max(0, local) * factor + imports;
    const fraction = row.used > 0 ? Math.min(1, available / row.used) : 1;
    visiting.delete(k);
    cache.set(k, fraction);
    return fraction;
  }
  return share;
}

// A factory may have served industry for hours before a household ever
// requested the same good. Only remember fully covered household demand.
// Forget it when the tier leaves or the player turns the need off.
export function rememberSupply(before: CompanionData, after: CompanionData) {
  if (before === after) return after;
  const old = settledLedgers(before, "anno1800");
  const current = settledLedgers(after, "anno1800");
  const was = coverage(old), now = coverage(current);
  let setups = after.islandSetups;
  for (const [island, ledger] of Object.entries(current)) {
    const setup = setups[island];
    const known = setup?.servedNeeds || {};
    const served: Record<string, number> = {};
    for (const row of ledger) for (const c of row.consumers || []) {
      if (!influxFor(c.tier, row.name) || !(c.tpm > 0)) continue;
      const id = c.tier + "|" + row.name;
      const prior = old[island]?.find(r => r.name === row.name)?.consumers?.find(x => x.tier === c.tier);
      const last = prior && was(island, row.name) >= 1 - 1e-9 ? prior.count : known[id];
      const count = now(island, row.name) >= 1 - 1e-9 ? c.count : Math.min(c.count, last || 0);
      if (count > 0) served[id] = count;
    }
    if (Object.keys(known).length === Object.keys(served).length &&
        Object.entries(served).every(([id, count]) => known[id] === count)) continue;
    if (setups === after.islandSetups) setups = { ...setups };
    setups[island] = { ...setup, servedNeeds: served };
  }
  return setups === after.islandSetups ? after : { ...after, islandSetups: setups };
}

// The task queue protects established residents before a workforce or goal
// threshold is crossed. The supply alert escalation still uses that threshold.
export function populationRisks(d: CompanionData, steps: ReturnType<typeof buildSteps>, ledgers: Ledgers,
  scope: "workforce" | "residents" = "workforce") {
  const rows = new Map<string, LedgerRow>();
  const queue = new Map<string, { island: string; need: string }>();
  const risks = new Map<string, string>();
  const share = coverage(ledgers);
  const losses = new Map<string, { island: string; tier: string; loss: number; needs: string[] }>();
  for (const [island, ledger] of Object.entries(ledgers)) {
    const known = d.islandSetups?.[island]?.servedNeeds;
    for (const row of ledger) {
      rows.set(key(island, row.name), row);
      for (const c of row.consumers || []) {
        const served = known?.[c.tier + "|" + row.name];
        const full = POP[c.tier]?.fh;
        if (!served || !full || !(c.tpm > 0)) continue;
        const loss = Math.min(served, c.count) / full * influxFor(c.tier, row.name) * (1 - share(island, row.name));
        if (loss < 1e-9) continue;
        const id = key(island, c.tier);
        const group = losses.get(id) || { island, tier: c.tier, loss: 0, needs: [] as string[] };
        group.loss += loss;
        group.needs.push(row.name);
        losses.set(id, group);
      }
    }
  }
  for (const { island, tier, loss, needs } of losses.values()) {
    if (scope === "residents") {
      for (const need of needs) queue.set(key(island, need), { island, need });
      continue;
    }
    const pop = d.islandPop?.[island] || {};
    const count = pop[tier] || 0;
    const target = d.islandSetups[island]?.growth?.target?.[tier] || 0;
    const pool = poolWorkforce(d, island, "anno1800");
    const work = pool?.rows ?? localWorkforce(d, island, "anno1800");
    const jobs = work.find(w => w.tier === tier);
    const totalLoss = pool ? pool.members.reduce((sum, name) =>
      sum + (losses.get(key(name, tier))?.loss || 0), 0) : loss;
    const understaffed = jobs && jobs.have >= jobs.need && Math.round(jobs.have - totalLoss) < jobs.need;
    const belowTarget = target > 0 && count >= target && Math.round(count - loss) < target;
    if (understaffed || belowTarget)
      for (const need of needs) queue.set(key(island, need), { island, need });
  }
  for (const [k, { island, need }] of queue) {
    const row = rows.get(k);
    if (!row || row.traded || share(island, row.name) >= 1 - 1e-9) continue;
    if (row.net < -1e-9) risks.set(k, need);
    for (const input of row.inputs || []) {
      const source = key(island, input);
      if (!queue.has(source)) queue.set(source, { island, need });
    }
    for (const imp of row.imp || []) {
      const source = key(imp.from, row.name);
      if (imp.tpm > 0 && !queue.has(source)) queue.set(source, { island: imp.from, need });
    }
  }
  // Include the dedicated suppliers of a repair, even if a shared input
  // was originally priced for a different end product.
  const suppliers = new Map<string, string[]>();
  for (const [island, builds] of Object.entries(steps)) {
    for (const step of Object.values(builds)) for (const output of step.forGoods || []) {
      const k = key(island, output);
      suppliers.set(k, [...(suppliers.get(k) || []), key(island, step.good)]);
    }
  }
  for (const [k, need] of risks) for (const input of suppliers.get(k) || [])
    if (!risks.has(input)) risks.set(input, need);
  return (island: string, good: string) => risks.get(key(island, good));
}
