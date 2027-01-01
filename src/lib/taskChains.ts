import { keyParts } from "./taskKey";
import { BUILD_TASK_NOTE, buildSteps, settledLedgers, taskBuilding, taskIsle } from "./autotasks";
import type { CompanionData, QuestItem } from "./store";
import type { Game } from "./games";

// A sequence is stored as ordinary prerequisite links. Only ready tasks can
// join, each once. None has a live predecessor, so no cycle can be formed.
export function chainTasks(quests: QuestItem[], ids: string[]) {
  if (ids.length < 2 || new Set(ids).size !== ids.length) return quests;
  const ready = new Map(quests.filter(q => !q.done && !q.w && q.id).map(q => [q.id, q]));
  if (ids.some(id => !ready.has(id))) return quests;
  const followers = new Set(ids.slice(1));
  const rest = quests.filter(q => !q.id || !followers.has(q.id));
  const waiting = ids.slice(1).map((id, i) => ({ ...ready.get(id)!, w: true, wb: [ids[i]] }));
  const done = rest.findIndex(q => q.done);
  rest.splice(done < 0 ? rest.length : done, 0, ...waiting);
  return rest;
}

// Only dedicated inputs travel back up a recipe. A Grain Farm serving
// Bread too, or covering an existing mill, must stay available.
function taskGraph(d: CompanionData, game: Game) {
  const qs = d.quests;
  const live = settledLedgers(d, game, true);
  const peers = new Map<number, Set<number>>();
  const link = (i: number, j: number) => {
    if (!peers.has(i)) peers.set(i, new Set());
    peers.get(i)!.add(j);
  };
  const steps = buildSteps(d, game);
  const children = new Map<number, Set<number>>();
  const ids = new Map(qs.map((q, i) => [q.id, i]));
  const texts = new Map(qs.map((q, i) => [q.t.trim().toLowerCase(), i]));
  const products = new Map<string, number[]>();
  const key = (island: string, good: string) => JSON.stringify([island, good]);
  const edge = (parent: number | undefined, child: number) => {
    if (parent === undefined || qs[parent].done) return;
    if (!children.has(parent)) children.set(parent, new Set());
    children.get(parent)!.add(child);
  };
  const builds = qs.flatMap((q, i) => {
    if (q.done) return [];
    for (const id of q.wb || []) edge(ids.get(id), i);
    for (const text of q.wq || []) edge(texts.get(text.trim().toLowerCase()), i);
    const kp = keyParts(q.k);
    if (kp?.kind !== "build" && q.note !== BUILD_TASK_NOTE) return [];
    const island = taskIsle(d, q);
    const building = kp?.kind === "build" && island
      ? Object.keys(steps[island] || {}).find(b => b.toLowerCase() === kp.name)
      : taskBuilding(q.t);
    const step = island && building && steps[island]?.[building];
    if (!step || !island) return [];
    const k = key(island, step.good);
    products.set(k, [...(products.get(k) || []), i]);
    return [{ i, island, step }];
  });
  for (const { i, island, step } of builds) {
    const uses = step.forGoods || [];
    const dedicated = uses.length === 1 && !live[island]?.some(r => r.name === step.good && r.net < -1e-9);
    for (const good of uses) for (const child of products.get(key(island, good)) || []) {
      edge(i, child);
      if (dedicated) { link(i, child); link(child, i); }
    }
  }
  const group = (from: number) => {
    const members = new Set([from]);
    for (const i of members) for (const j of peers.get(i) || []) members.add(j);
    return members;
  };
  return { group, children, ids };
}

type Children = Map<number, Set<number>>;
function ordered(moving: Set<number>, children: Children) {
  // A shared input may feed a factory both directly and through another
  // building. Wait for every moved parent before putting that factory back.
  const pending = new Map<number, number>();
  for (const i of moving) for (const child of children.get(i) || [])
    pending.set(child, (pending.get(child) || 0) + 1);
  const order = new Set([...moving].filter(i => !pending.has(i)));
  for (const i of order) for (const child of children.get(i) || []) {
    if (!moving.has(child)) continue;
    pending.set(child, pending.get(child)! - 1);
    if (!pending.get(child)) order.add(child);
  }
  // Preserve each member of any pre-existing cycle exactly once.
  for (const i of moving) order.add(i);
  return order;
}

// Keep an external prerequisite on the whole batch, including saves where
// only one ingredient was parked. Explicit waits within a recipe stay intact.
export function recipeWaits(d: CompanionData, game: Game) {
  const qs = d.quests;
  if (!qs.some(q => q.w && q.wb?.length && !q.done && q.note === BUILD_TASK_NOTE)) return qs;
  const { group, children, ids } = taskGraph(d, game);
  const moved = new Set<number>();
  const waiting: QuestItem[] = [];
  for (const [i, q] of qs.entries()) {
    if (!q.w || !q.wb?.length || q.done || moved.has(i)) continue;
    const batch = group(i);
    if (![...batch].some(j => !qs[j].w && !moved.has(j))) continue;
    // An internal or downstream prerequisite could make the batch wait on itself.
    const downstream = new Set(batch);
    for (const j of downstream) for (const k of children.get(j) || []) downstream.add(k);
    const blockers = q.wb.filter(id => {
      const b = ids.get(id);
      return b !== undefined && !qs[b].done && !downstream.has(b);
    });
    if (!blockers.length) continue;
    const members = new Set([...batch].filter(j => j === i || !qs[j].w));
    for (const j of ordered(members, children)) {
      moved.add(j);
      waiting.push(j === i ? q : { ...qs[j], w: true, wb: blockers, wr: undefined });
    }
  }
  if (!waiting.length) return qs;
  const rest = qs.filter((_, i) => !moved.has(i));
  const done = rest.findIndex(q => q.done);
  rest.splice(done < 0 ? rest.length : done, 0, ...waiting);
  return rest;
}

export function recipeGroup(d: CompanionData, game: Game, from: number) {
  return taskGraph(d, game).group(from);
}

// Arrow moves skip over the rest of the same recipe, even when a filter
// hides intervening tasks. An unrelated single row keeps its old swap.
export function moveRecipe(d: CompanionData, game: Game, from: number, to: number, visible: number[]) {
  const { group, children } = taskGraph(d, game);
  const members = new Set([...group(from)].filter(i => !d.quests[i].w));
  if (members.size < 2) return;
  const direction = visible.indexOf(to) > visible.indexOf(from) ? 1 : -1;
  let at = visible.indexOf(to);
  while (members.has(visible[at])) at += direction;
  const target = d.quests[visible[at]];
  if (!target) return d.quests;
  const rest = d.quests.filter((_, i) => !members.has(i));
  rest.splice(rest.indexOf(target) + Number(direction > 0), 0, ...Array.from(ordered(members, children), i => d.quests[i]));
  return rest;
}

export function deferChain(d: CompanionData, game: Game, from: number, to: number) {
  const qs = d.quests;
  if (!qs[from] || !qs[to] || qs[from].done || qs[from].w || qs[to].done || qs[to].w) return qs;
  const { group, children } = taskGraph(d, game);
  const moving = group(from);
  for (const parent of moving) for (const child of children.get(parent) || []) moving.add(child);
  const order = ordered(moving, children);
  const ready: QuestItem[] = [], waiting: QuestItem[] = [];
  const deferredAt = Date.now();
  for (const i of order) (qs[i].w ? waiting : ready).push({ ...qs[i], deferredAt, passed: undefined });
  const rest = qs.filter((_, i) => !moving.has(i));
  const at = qs.slice(0, to + 1).filter((_, i) => !moving.has(i)).length;
  rest.splice(at, 0, ...ready);
  const done = rest.findIndex(q => q.done);
  rest.splice(done < 0 ? rest.length : done, 0, ...waiting);
  return rest;
}
