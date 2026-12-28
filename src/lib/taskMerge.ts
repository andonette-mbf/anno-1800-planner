// M14 2c. Compare the three versions of each task, including absence (a
// deletion). A null result means keep the local copy in History instead.
import type { Game } from "./games";
import type { GameSaves, QuestItem } from "./store";
import { orderKeys } from "./taskKey";

type Saves = Record<Game, GameSaves>;

// Postgres JSON and localStorage can return fields in different orders.
// Array order matters, object property order does not.
function canonical(value: unknown): string | undefined {
  return JSON.stringify(value, (key, v) => {
    // TaskLink is a set. SQL can return blockers in a different order.
    if (key === "wb" && Array.isArray(v)) return [...v].sort();
    return v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]))
      : v;
  });
}
const same = (a: unknown, b: unknown) => a === b || canonical(a) === canonical(b);

function tasksById(tasks: QuestItem[]) {
  const byId = new Map<string, QuestItem>();
  for (const task of tasks) {
    if (!task.id || byId.has(task.id)) return null;
    byId.set(task.id, task);
  }
  return byId;
}

// Two individually safe waits can together create a cycle.
function cyclic(tasks: QuestItem[]) {
  const waits = new Map(tasks.filter(q => !q.done && q.w).map(q => [q.id!, q.wb ?? []]));
  const visiting = new Set<string>();
  function visit(id: string): boolean {
    if (visiting.has(id)) return true;
    const deps = waits.get(id);
    if (!deps) return false;
    visiting.add(id);
    if (deps.some(visit)) return true;
    visiting.delete(id);
    waits.delete(id);
    return false;
  }
  return [...waits.keys()].some(visit);
}

export function mergeTasks(base: QuestItem[], local: QuestItem[], remote: QuestItem[]): QuestItem[] | null {
  const before = tasksById(base), here = tasksById(local), there = tasksById(remote);
  if (!before || !here || !there) return null;
  const merged: QuestItem[] = [];
  for (const id of new Set([...before.keys(), ...here.keys(), ...there.keys()])) {
    const old = before.get(id), a = here.get(id), b = there.get(id);
    const changed = !same(a, old);
    if (changed && !same(b, old) && !same(a, b)) return null;
    const task = changed ? a : b;
    if (task) merged.push(task);
  }
  if (cyclic(merged)) return null;
  // Simultaneous inserts can get the same position. Use id to break ties
  // identically on both devices, then repair only the colliding keys.
  const group = (q: QuestItem) => q.done ? 2 : q.w ? 1 : 0;
  const compare = (x: string, y: string) => x < y ? -1 : x > y ? 1 : 0;
  merged.sort((a, b) => group(a) - group(b) || compare(a.p || "", b.p || "") || compare(a.id!, b.id!));
  return orderKeys(merged);
}

export function mergeTaskEdits(base: Saves, local: Saves, remote: Saves): Saves | null {
  const result = { ...remote };
  let edited = false;
  for (const game of Object.keys(local) as Game[]) {
    const old = base[game], a = local[game], b = remote[game];
    if (!old || !b || !same(a.list, old.list) || !same(b.list, old.list)) return null;
    const data = { ...b.data };
    for (const { id } of a.list) {
      if (!old.data?.[id] || !a.data[id] || !b.data[id]) return null;
      const { quests: original, ...prior } = old.data[id];
      const { quests: mine, ...here } = a.data[id];
      const { quests: theirs, ...there } = b.data[id];
      if (!Array.isArray(original)) return null;
      // Completing a build task can also update inventory. Keep one side's
      // accompanying changes intact. Never guess between competing ledgers.
      const localOther = !same(here, prior);
      if (localOther && !same(there, prior) && !same(here, there)) return null;
      if (!same(mine, original)) edited = true;
      const quests = mergeTasks(original, mine, theirs);
      if (!quests) return null;
      data[id] = { ...(localOther ? here : there), quests };
    }
    result[game] = { ...b, cur: a.cur === old.cur ? b.cur : a.cur, data };
  }
  return edited ? result : null;
}
