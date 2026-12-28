import { BUILD_TASK_NOTE, buildSteps, buildTaskText, preparedSlice, type BuildWhy } from "./autotasks";
import { DATASETS } from "./dataset";
import { GAME_CONTENT, type Game } from "./games";
import { islandPaused } from "./islandSetup";
import { placedSwaps } from "./items";
import { islandLedger, itemGood, SILO_ON } from "./ledger";
import { objectives } from "./milestones";
import { growthStep } from "./progression";
import { projectGrowth } from "./projection";
import { settledLedgers } from "./settlement";
import type { CompanionData, QuestItem } from "./store";
import { taskKey } from "./taskKey";
import { buildingWorkforce, islandWorkforce, poolWorkforce } from "./workforce";

type Node = { t: string; note: string; k?: string; parents: Set<Node> };
const lower = (s: string) => s.trim().toLowerCase();
const rate = (n: number) => Math.ceil(n * 100) / 100;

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
  const note = "Unlock preparation · " + island + " · " + goal.title;
  function node(t: string, message = note, k?: string) {
    const id = k || lower(t);
    if (!nodes.has(id)) nodes.set(id, { t, note: message, k, parents: new Set() });
    return nodes.get(id)!;
  }
  const growth = growthStep(d, game, island);
  const finish = growth ? node(growth.t, growth.note, taskKey("grow", setup?.id))
    : node(island + ": confirm " + goal.title, note + ". Verify in game and update the recorded residents or supply band.");
  const built = new Set((d.islandChecks[island] || []).filter(c => c.done && !c.off).map(c => lower(c.t)));
  for (const h of report?.housing || []) {
    if (h.target > h.now && h.count && (!h.recorded || h.recorded < h.count))
      finish.parents.add(node(`${island}: provide ${h.count} houses in total for ${h.label}`));
    for (const service of h.services) if (!built.has(lower(service))) {
      const existing = d.quests.find(q => !q.done && lower(q.t) === lower(island + ": Build " + service));
      finish.parents.add(node(existing?.t || island + ": check access to " + service));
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
  if (setup?.purpose?.output) need(island,setup.purpose.output.good,finish);
  // A running bakery can still lack flour. Follow the inputs without
  // adding a second bakery, and include any shortage of its existing crew.
  const running = new Map<string,Set<string>>();
  const providers = new Map<string,Set<Node>>();
  const jobs = new Map<Node,{ name:string; building:string; step:BuildWhy }>();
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
      jobs.set(build,{name,building,step});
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
        const inputKey = key(name,input.name);
        if (!running.has(k)) running.set(k,new Set());
        running.get(k)!.add(inputKey);
        work.set(inputKey,{name,good:input.name});
      }
      const w = buildingWorkforce(c.t,region,game);
      if (w) {
        const pool = poolWorkforce(d,name,game);
        const balance = (pool?.rows || islandWorkforce(lines,d.islandPop[name] || {},region,game)).find(r=>r.tier===w.tier);
        if (balance && balance.need > balance.have)
          supply.add(node(name + ": check staffing for " + balance.lbl,
            note + " · " + (balance.need-balance.have) + " missing from current jobs."));
      }
    }
    for (const source of d.islands) {
      if (source === name) continue;
      const row = rows[source]?.find(r => lower(r.name) === lower(good));
      const amount = (row?.exp || []).reduce((n,e) => lower(e.to) === lower(name) ? n + e.tpm : n,0);
      if (amount <= 1e-9) continue;
      const transfer = node(`${source}: verify ${good} delivery to ${name}`, note + ` · Allow ${rate(amount)} t/min. Check cargo and lap time.`);
      supply.add(transfer);
      need(source,good,transfer);
    }
  }
  for (const [k,users] of requested) {
    const upstream = new Set([k]);
    for (const input of upstream) {
      for (const next of running.get(input) || []) upstream.add(next);
      for (const user of users) for (const parent of providers.get(input) || []) user.parents.add(parent);
    }
  }

  const pools = new Map<string,{name:string; tier:string; spare:number; jobs:number; users:Node[]}>();
  for (const [build,{name,building,step}] of jobs) {
    const region = d.islandRegions[name];
    const w = !step.tpm && !building.startsWith(SILO_ON) && buildingWorkforce(building,region,game);
    if (!w) continue;
    const pool = poolWorkforce(d,name,game);
    const id = JSON.stringify([pool?.members || [name],w.tier]);
    const local = d.islandPop[name] || {};
    const existing = pool?.rows || islandWorkforce(d.islandChecks[name] || [],local,region,game);
    const spare = (pool?.have[w.tier] || local[w.tier] || 0) - (existing.find(r => r.tier === w.tier)?.need || 0);
    const group = pools.get(id) || { name,tier:w.tier,spare,jobs:0,users:[] as Node[] };
    group.jobs += step.count * w.n;
    group.users.push(build);
    pools.set(id,group);
  }
  for (const {name,tier,spare,jobs,users} of pools.values()) {
    if (spare >= jobs) continue;
    const check = node(`${name}: check staffing for ${DATASETS[game].pop[tier].lbl}`,
      note + ` · ${jobs-spare} more needed across the workforce pool. Check housing or commuters.`);
    for (const user of users) user.parents.add(check);
  }
  const ordered = new Set<Node>();
  while (ordered.size < nodes.size) {
    const size = ordered.size;
    for (const n of nodes.values()) if ([...n.parents].every(p => ordered.has(p))) ordered.add(n);
    if (size === ordered.size) {
      warnings.add("Circular supply dependencies. Check the assigned producers and routes before chaining.");
      break;
    }
  }
  return { data, goal, nodes:[...ordered], finish, warnings:[...warnings] };
}

// Merge with the real queue by stable build/growth key, then text. Preserve
// existing blockers. Refuse any new edge that would close a dependency cycle.
export function queueUnlock(d: CompanionData, game: Game, island: string, mint: () => string) {
  const plan = unlockChain(d,game,island);
  if (!plan || plan.warnings.length) return d;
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
