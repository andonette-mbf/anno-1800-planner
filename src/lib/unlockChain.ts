import { BUILD_TASK_NOTE, buildSteps, buildTaskText, preparedSlice } from "./autotasks";
import { DATASETS } from "./dataset";
import { GAME_CONTENT, type Game } from "./games";
import { exportGoals, islandPaused } from "./islandSetup";
import { placedSwaps } from "./items";
import { islandLedger, itemGood, SILO_ON } from "./ledger";
import { objectives } from "./milestones";
import { growthStep } from "./progression";
import { projectGrowth } from "./projection";
import { settledLedgers } from "./settlement";
import type { CompanionData, QuestItem } from "./store";
import { taskKey } from "./taskKey";

type Node = { t: string; note: string; k?: string; parents: Set<Node> };
const lower = (s: string) => s.trim().toLowerCase();

// Start at the gate. Only follow a supplier for an actual settled movement,
// including the virtual exports assigned by "Make on". A product can have
// several parents (shared ingredients, several suppliers, mine plus import).
export function unlockChain(d: CompanionData, game: Game, island: string) {
  const goal = objectives(d, game, island)[0];
  if (!goal) return;
  const setup = d.islandSetups[island];
  const data = { ...d, islandSetups: { ...d.islandSetups, [island]: { ...setup, prepare: goal.id } } };
  const projected = preparedSlice(data, game);
  const rows = settledLedgers(projected, game, true);
  const builds = buildSteps(data, game);
  const report = projectGrowth(d, game, island, goal.targets, 100, goal.band);
  const nodes = new Map<string,Node>();
  const warnings = new Set<string>();
  function node(t: string, message: string, k?: string) {
    const id = k || lower(t);
    if (!nodes.has(id)) nodes.set(id, { t, note: message, k, parents: new Set() });
    return nodes.get(id)!;
  }
  const growth = growthStep(d, game, island);
  // 117 has no population milestone to tick. Use an internal root to
  // trace its supply requirements, then queue only the work itself.
  const finish: Node = growth ? node(growth.t, growth.note, taskKey("grow", setup?.id))
    : { t: goal.title, note: "", parents: new Set() };
  const built = new Set((d.islandChecks[island] || []).filter(c => c.done && !c.off).map(c => lower(c.t)));
  for (const h of report?.housing || []) {
    for (const service of h.services) if (!built.has(lower(service))) {
      const existing = d.quests.find(q => !q.done && lower(q.t) === lower(island + ": Build " + service));
      if (existing) finish.parents.add(node(existing.t, existing.note || "", existing.k));
    }
  }

  const key = (name: string, good: string) => JSON.stringify([name,lower(good)]);
  const requested = new Map<string, Set<Node>>();
  const work = new Map<string, { name: string; good: string }>();
  function need(name: string, good: string, consumer: Node) {
    const k = key(name,good);
    if (!requested.has(k)) requested.set(k,new Set());
    requested.get(k)!.add(consumer);
    work.set(k,{ name,good });
  }
  for (const r of rows[island] || []) if (r.res) need(island,r.name,finish);
  for (const goal of exportGoals(setup?.purpose)) need(island,goal.good,finish);
  // A running bakery can still lack flour. Follow the inputs without
  // adding a second bakery.
  const upstreamGoods = new Map<string,Set<string>>();
  function follow(k: string, name: string, good: string) {
    const upstream = key(name,good);
    if (!upstreamGoods.has(k)) upstreamGoods.set(k,new Set());
    upstreamGoods.get(k)!.add(upstream);
    work.set(upstream,{name,good});
  }
  const providers = new Map<string,Set<Node>>();
  // Map iteration consumes each unique island/good once, even on a loop.
  for (const [k,{name,good}] of work) {
    const supply = new Set<Node>();
    providers.set(k,supply);
    if (islandPaused(d.islandSetups[name])) {
      warnings.add(name + " is paused. Check its supply of " + good + " before proceeding.");
      continue;
    }
    for (const [building, step] of Object.entries(builds[name] || {})) {
      if (lower(step.good) !== lower(good)) continue;
      const build = node(buildTaskText(name,building,step.count), BUILD_TASK_NOTE,
        taskKey("build",d.islandSetups[name]?.id,building));
      supply.add(build);
      for (const input of Object.values(builds[name] || {}))
        if (input.forGoods?.includes(step.good)) need(name,input.good,build);
      // Inputs made elsewhere have no local build step.
      if (!step.tpm && !building.startsWith(SILO_ON)) {
        const region = GAME_CONTENT[game].regionNum[d.islandRegions[name]];
        const inputs = islandLedger([{ t:building,done:true }],game,region,undefined,undefined,undefined,undefined,
          { swap:placedSwaps(game,d.islandItems?.[name]) });
        for (const r of inputs) if (r.used) need(name,r.name,build);
      }
    }
    const region = d.islandRegions[name];
    const lines = d.islandChecks[name] || [];
    for (const c of lines) {
      if (!c.done || c.off) continue;
      const id = itemGood(c.t, game);
      if (!id || lower(DATASETS[game].goods[id]?.name || "") !== lower(good)) continue;
      const inputs = islandLedger([c],game,GAME_CONTENT[game].regionNum[region],undefined,undefined,undefined,undefined,
        { swap:placedSwaps(game,d.islandItems?.[name]) });
      for (const input of inputs) if (input.used > 0) {
        follow(k,name,input.name);
      }
    }
    for (const source of d.islands) {
      if (source === name) continue;
      const row = rows[source]?.find(r => lower(r.name) === lower(good));
      const amount = (row?.exp || []).reduce((n,e) => lower(e.to) === lower(name) ? n + e.tpm : n,0);
      if (amount <= 1e-9) continue;
      // An existing trade link connects production directly to consumption.
      // Transport quantities belong in the forecast, not in the checklist.
      follow(k,source,good);
    }
  }
  for (const [k,users] of requested) {
    const upstream = new Set([k]);
    for (const input of upstream) {
      for (const next of upstreamGoods.get(input) || []) upstream.add(next);
      for (const user of users) for (const parent of providers.get(input) || []) user.parents.add(parent);
    }
  }

  const ordered = new Set<Node>();
  while (ordered.size < nodes.size) {
    const size = ordered.size;
    for (const n of nodes.values()) if ([...n.parents].every(p => ordered.has(p))) ordered.add(n);
    if (size === ordered.size) {
      warnings.add("Circular supply dependencies. Check the assigned producers and routes before adding these steps.");
      break;
    }
  }
  return { data, goal, nodes:[...ordered], finish, warnings:[...warnings] };
}

// Merge with the real queue by stable build/growth key, then text. Preserve
// existing blockers. Refuse any new edge that would close a dependency cycle.
export function queueUnlock(d: CompanionData, game: Game, island: string, mint: () => string) {
  const plan = unlockChain(d,game,island);
  if (!plan || !plan.nodes.length || plan.warnings.length) return d;
  const qs = d.quests.map(q => ({...q}));
  const tasks = new Map<Node,QuestItem>();
  for (const n of plan.nodes) {
    let q = qs.find(q => !q.done && ((n.k && n.k === q.k) || lower(n.t) === lower(q.t)));
    if (!q) {
      q = { t:n.t, note:n.note, ...(n.k && {k:n.k}), done:false, added:Date.now(), sess:d.sessions || 0 };
      qs.push(q);
    }
    q.id ||= mint();
    tasks.set(n,q);
  }
  const byId = new Map(qs.filter(q => !q.done && q.id).map(q => [q.id,q]));
  const byText = new Map(qs.filter(q => !q.done).map(q => [lower(q.t),q]));
  for (const [n,q] of tasks) for (const p of n.parents) {
    const parent = tasks.get(p)!;
    if (q.wb?.includes(parent.id!) || q.wt || q.wn) continue;
    const seen = new Set([parent]);
    for (const x of seen) {
      for (const id of x.wb || []) if (byId.has(id)) seen.add(byId.get(id)!);
      for (const text of x.wq || []) if (byText.has(lower(text))) seen.add(byText.get(lower(text))!);
    }
    if (seen.has(q)) continue;
    q.w = true;
    q.wb = [...(q.wb || []),parent.id!];
    delete q.wr;
  }
  const group = (q: QuestItem) => q.done ? 2 : q.w ? 1 : 0;
  return { ...plan.data, quests:qs.sort((a,b) => group(a)-group(b)) };
}
