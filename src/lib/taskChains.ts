import { keyParts } from "./taskKey";
import { BUILD_TASK_NOTE, buildSteps, taskBuilding, taskIsle } from "./autotasks";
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

// Derived recipe edges only travel downstream and stay on the same island.
// Explicit dependencies can cross islands. Never turn inferred edges into
// stored blockers: recipes change, and two chains can share an input.
export function deferChain(d: CompanionData, game: Game, from: number, to: number) {
  const qs = d.quests;
  if (!qs[from] || !qs[to] || qs[from].done || qs[from].w || qs[to].done || qs[to].w) return qs;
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
  for (const { i, island, step } of builds)
    for (const good of step.forGoods || [])
      for (const child of products.get(key(island, good)) || []) edge(i, child);

  // Set iteration visits each reachable task once, even with cyclic input.
  const moving = new Set([from]);
  for (const parent of moving) for (const child of children.get(parent) || []) moving.add(child);
  // A shared input may feed a factory both directly and through another
  // building. Wait for every moved parent before putting that factory back.
  const pending = new Map<number, number>();
  for (const i of moving) for (const child of children.get(i) || [])
    pending.set(child, (pending.get(child) || 0) + 1);
  const order = new Set([...moving].filter(i => !pending.has(i)));
  for (const i of order) for (const child of children.get(i) || []) {
    pending.set(child, pending.get(child)! - 1);
    if (!pending.get(child)) order.add(child);
  }
  // Preserve each member of any pre-existing cycle exactly once.
  for (const i of moving) order.add(i);
  const ready: QuestItem[] = [], waiting: QuestItem[] = [];
  for (const i of order) (qs[i].w ? waiting : ready).push(qs[i]);
  const rest = qs.filter((_, i) => !moving.has(i));
  const at = qs.slice(0, to + 1).filter((_, i) => !moving.has(i)).length;
  rest.splice(at, 0, ...ready);
  const done = rest.findIndex(q => q.done);
  rest.splice(done < 0 ? rest.length : done, 0, ...waiting);
  return rest;
}
