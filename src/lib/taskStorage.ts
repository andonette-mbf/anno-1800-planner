// M14 2d. Live storage and the portable sync/History format deliberately
// differ. Only a marked live document reads Task and TaskLink as its source.
import { randomUUID } from "node:crypto";
import { skeletonOf, type Tables, type TaskRow } from "./skeleton";
import { orderKeys } from "./taskKey";

type Field = string | number | boolean | Field[] | { [key: string]: Field };
type QueueInfo = { fleet?: { [key: string]: Field }; passed?: number; deferredAt?: number };
type Quest = QueueInfo & { id?: string; p?: string; t: string; done?: boolean; w?: boolean; wb?: string[]; wq?: string[] };
type Slot = { quests?: Quest[]; queueInfo?: Record<string, QueueInfo> };
type GameSlots = { list: { id: string; name: string }[]; cur: string; data: Record<string, Slot> };
type Document = Slot & { g117?: Slot; saves?: Record<string, GameSlots>; taskStorage?: string };

export class InvalidSave extends Error {}
const FORMAT = "postgres-v1";
export function storedInTables(data: unknown) {
  const marker = (data as Document)?.taskStorage;
  if (marker !== undefined && marker !== FORMAT) throw new InvalidSave("Unknown task storage format");
  return marker === FORMAT;
}

function slots(doc: Document) {
  const entries = Object.entries(doc.saves ?? {});
  if (!entries.length) throw new InvalidSave("Missing saves");
  const result = new Map<string, Slot>();
  for (const [game, g] of entries) {
    if (!Array.isArray(g?.list) || !g.list.length || !g.data ||
        g.list.length !== Object.keys(g.data).length || !g.list.some(s => s.id === g.cur))
      throw new InvalidSave("Incomplete save list");
    for (const s of g.list) {
      const key = game + ":" + s.id;
      if (typeof s.id !== "string" || result.has(key) || !Object.prototype.hasOwnProperty.call(g.data, s.id) || !g.data[s.id])
        throw new InvalidSave("Missing or repeated save");
      result.set(key, g.data[s.id]);
    }
  }
  return result;
}

// Old History versions can predate saves, permanent IDs and order keys.
// Upgrade those copies before both storing and returning a restore.
export function upgradeRestore(data: unknown) {
  const doc = structuredClone(data) as Document;
  if (!doc.saves) {
    const { g117, ...main } = doc;
    const one = (d: Slot): GameSlots => ({ list: [{ id: "", name: "Main" }], cur: "", data: { "": d } });
    doc.saves = { anno1800: one(main), ...(g117 ? { anno117: one(g117) } : {}) };
  }
  for (const slot of slots(doc).values()) {
    slot.quests = orderKeys((slot.quests ?? []).map(q => ({
      ...q, id: q.id || "t" + randomUUID().replace(/-/g, "").slice(0, 24),
    })));
  }
  const { compact, tables } = splitTasks(doc);
  return joinTasks(compact, tables);
}

export function splitTasks(data: unknown) {
  const compact = structuredClone(data) as Document;
  if (storedInTables(compact)) throw new InvalidSave("Expected a complete save");
  const all = slots(compact);
  let count = 0;
  for (const slot of all.values()) {
    if (!Array.isArray(slot.quests)) throw new InvalidSave("Missing task list");
    count += slot.quests.length;
    slot.quests = orderKeys(slot.quests);
  }
  const tables = skeletonOf(compact);
  // skeletonOf tolerates a legacy task with no id for diagnostics. Dropping
  // it when removing the original arrays would be irreversible.
  if (tables.tasks.length !== count) throw new InvalidSave("Missing or duplicate task id or text");
  // Keep optional queue history in the save alongside the task tables.
  for (const slot of all.values()) {
    const info = Object.fromEntries((slot.quests ?? []).flatMap(q =>
      q.id && (q.passed || q.deferredAt || q.fleet) ? [[q.id, { ...(q.fleet && { fleet: q.fleet }), passed: q.passed, deferredAt: q.deferredAt }]] : []));
    if (Object.keys(info).length) slot.queueInfo = info;
    else delete slot.queueInfo;
    delete slot.quests;
  }
  delete compact.quests;
  if (compact.g117) delete compact.g117.quests;
  compact.taskStorage = FORMAT;
  return { compact, tables };
}

function quest(t: TaskRow, blockers?: string[]) {
  return {
    t: t.text, done: t.state === "done", added: t.addedAt, sess: t.sess,
    ...(t.note && { note: t.note }),
    ...(t.state === "waiting" && { w: true }),
    ...(t.waitNote && { wn: t.waitNote }),
    ...(blockers?.length && { wb: blockers.sort() }),
    ...(t.timerAt && { wt: t.timerAt }),
    ...(t.rang && { wr: t.rang }),
    ...(t.key && { k: t.key }),
    p: t.pos, id: t.id,
  };
}

export function joinTasks(data: unknown, tables: Pick<Tables, "tasks" | "links">) {
  const doc = structuredClone(data) as Document;
  if (!storedInTables(doc)) return doc;
  delete doc.taskStorage;
  const all = slots(doc);
  for (const slot of all.values()) slot.quests = [];
  const deps = new Map<string, string[]>();
  for (const { taskId, blockerId } of tables.links) {
    const list = deps.get(taskId) ?? [];
    list.push(blockerId);
    deps.set(taskId, list);
  }
  // JS order keys are bytewise, independent of the database collation.
  for (const t of [...tables.tasks].sort((a, b) => a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : 0)) {
    const slot = all.get(t.saveId);
    if (!slot) throw new InvalidSave("Task belongs to an unknown save");
    const info = slot.queueInfo?.[t.id];
    slot.quests!.push({ ...quest(t, deps.get(t.id)), ...(info?.passed && { passed: info.passed }),
      ...(info?.deferredAt && { deferredAt: info.deferredAt }), ...(info?.fleet && { fleet: info.fleet }) });
  }
  for (const slot of all.values()) delete slot.queueInfo;
  const mirror = (g: GameSlots) => (g.data[""] ?? g.data[g.cur]).quests;
  if (doc.saves?.anno1800) doc.quests = mirror(doc.saves.anno1800);
  if (doc.g117 && doc.saves?.anno117) doc.g117.quests = mirror(doc.saves.anno117);
  return doc;
}
