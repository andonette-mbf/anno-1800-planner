// M14 stages 1–2 — the tables beside the blob: a row per save game, per island
// and (stage 2) per task, each with a permanent id, plus a link row for every
// "this task waits on that one". The rules live here over a small
// storage interface (as stateHistory.ts does), so the API routes (Prisma) and
// tests/skeleton.test.mjs (an in-memory backend) run the same code. No imports
// on purpose.
//
// The blob is still the home of the data. Every time it is written the
// skeleton is worked out from it and the tables are brought in line — rows are
// matched by ID, so an island that changes name or place keeps its row. The
// check (`compareSkeleton`) reads the tables back and says whether they agree
// with the blob; that is the "run both side by side" step before any later
// stage lets a table become the home of something.

export interface SaveRow {
  /** "<game>:<save id>" — the first save of a game has the id "". */
  id: string;
  game: string;
  key: string;
  name: string;
  pos: number;
  current: boolean;
}
export interface IslandRow {
  id: string;
  saveId: string;
  name: string;
  region: string;
  pos: number;
}
/** One task. `state` is where it sits in the list: open, waiting (parked) or
 *  done. `islandId` is the island its key names (a task the app wrote), else
 *  the one its "Island: …" prefix names, when that island has a row. `key` is
 *  the app's handle on its own tasks ("" for one you typed). `pos` is the
 *  task's sortable order key — text, so moving one task is one row. Times are
 *  epoch ms; 0 = none. */
export interface TaskRow {
  id: string;
  saveId: string;
  islandId: string | null;
  text: string;
  note: string;
  state: "open" | "waiting" | "done";
  waitNote: string;
  timerAt: number;
  /** Why it came back by itself: "" | "timer" | "deps". */
  rang: string;
  key: string;
  pos: string;
  addedAt: number;
  sess: number;
}
/** `taskId` waits on `blockerId` — two ids, in the save (`wb`) as here. A save
 *  from before M14 stage 2b says it by the blocker's TEXT (`wq`), which is
 *  still read. */
export interface LinkRow {
  taskId: string;
  blockerId: string;
}
export interface Tables {
  saves: SaveRow[];
  islands: IslandRow[];
  tasks: TaskRow[];
  links: LinkRow[];
}
export interface Skeleton extends Tables {
  /** Islands and tasks left out, as "Save name: thing" — no id yet (the app
   *  gives one within a moment of loading), or an id something else has. */
  waiting: string[];
}
/** What to do to the tables to make them say what the blob says. `add` rows
 *  are new, `set` rows exist and differ, `del` are ids to remove. */
export interface Changes {
  saves: { add: SaveRow[]; set: SaveRow[]; del: string[] };
  islands: { add: IslandRow[]; set: IslandRow[]; del: string[] };
  tasks: { add: TaskRow[]; set: TaskRow[]; del: string[] };
  links: { add: LinkRow[]; del: LinkRow[] };
}
export interface SkeletonBackend {
  read(): Promise<Tables>;
  /** Apply the changes as one unit. */
  apply(c: Changes): Promise<void>;
}

const ISLAND_ID = /^i[a-z0-9]{6,24}$/;
const TASK_ID = /^t[a-z0-9]{6,24}$/;
const TASK_KEY = /^(build|unlock|grow|leave)\|(i[a-z0-9]{6,24})\|[^|]*$/;
const ORDER_KEY = /^[0-9a-z]{1,12}$/;
type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const lower = (x: string) => x.trim().toLowerCase();

/** The saves, islands and tasks a synced blob holds. A blob from before
 *  `saves` existed has one save per legacy slot: the top level is Anno 1800's,
 *  `g117` Anno 117's. */
export function skeletonOf(blob: unknown): Skeleton {
  const b = obj(blob);
  const out: Skeleton = { saves: [], islands: [], tasks: [], links: [], waiting: [] };
  const seen = new Set<string>();
  const games: [string, { list: { id: string; name: string }[]; cur: string; data: Obj }][] = [];
  const saves = obj(b.saves);
  if (Object.keys(saves).length) {
    for (const [game, raw] of Object.entries(saves)) {
      const gs = obj(raw);
      const list = (Array.isArray(gs.list) ? gs.list : [])
        .map((s) => obj(s))
        .filter((s) => typeof s.id === "string")
        .map((s) => ({ id: s.id as string, name: String(s.name ?? "").trim() || "Main" }));
      games.push([game, { list, cur: typeof gs.cur === "string" ? gs.cur : "", data: obj(gs.data) }]);
    }
  } else {
    const one = (d: unknown) => ({ list: [{ id: "", name: "Main" }], cur: "", data: { "": d } });
    if (Array.isArray(b.islands) || Array.isArray(b.quests)) games.push(["anno1800", one(b)]);
    if (b.g117) games.push(["anno117", one(b.g117)]);
  }
  for (const [game, gs] of games) {
    const keys = new Set<string>();
    gs.list.forEach((s, pos) => {
      if (keys.has(s.id)) return;
      keys.add(s.id);
      const saveId = `${game}:${s.id}`;
      out.saves.push({ id: saveId, game, key: s.id, name: s.name, pos, current: gs.cur === s.id });
      const d = obj(gs.data[s.id]);
      const setups = obj(d.islandSetups);
      const regions = obj(d.islandRegions);
      /** This save's islands that have a row, by lower-cased name. */
      const isleId = new Map<string, string>();
      (Array.isArray(d.islands) ? d.islands : []).forEach((n, ipos) => {
        if (typeof n !== "string") return;
        const id = obj(setups[n]).id;
        if (typeof id !== "string" || !ISLAND_ID.test(id) || seen.has(id)) {
          out.waiting.push(`${s.name}: ${n}`);
          return;
        }
        seen.add(id);
        isleId.set(lower(n), id);
        out.islands.push({
          id,
          saveId,
          name: n,
          region: typeof regions[n] === "string" ? (regions[n] as string) : "",
          pos: ipos,
        });
      });
      // Tasks. A blocker is the blocking task's id. One still named by its
      // text (a save from before stage 2b): the first NOT-done task with that
      // text is the one meant (the store's own rule).
      const isleIds = new Set(isleId.values());
      const byText = new Map<string, string>();
      const openIds = new Set<string>();
      const mine: { row: TaskRow; wb: string[]; wq: string[] }[] = [];
      (Array.isArray(d.quests) ? d.quests : []).forEach((raw, tpos) => {
        const q = obj(raw);
        const text = typeof q.t === "string" ? q.t : "";
        if (!text) return;
        const id = q.id;
        if (typeof id !== "string" || !TASK_ID.test(id) || seen.has(id)) {
          out.waiting.push(`${s.name}: ${text}`);
          return;
        }
        seen.add(id);
        const done = q.done === true;
        if (!done && !byText.has(lower(text))) byText.set(lower(text), id);
        if (!done) openIds.add(id);
        const prefix = /^([^:]+):/.exec(text)?.[1];
        const key = typeof q.k === "string" && TASK_KEY.test(q.k) ? q.k : "";
        const keyIsle = key ? TASK_KEY.exec(key)![2] : "";
        mine.push({
          row: {
            id,
            saveId,
            islandId: key
              ? (isleIds.has(keyIsle) ? keyIsle : null)
              : (prefix && isleId.get(lower(prefix))) || null,
            text,
            note: typeof q.note === "string" ? q.note : "",
            state: done ? "done" : q.w === true ? "waiting" : "open",
            waitNote: typeof q.wn === "string" ? q.wn : "",
            timerAt: Number(q.wt) > 0 ? Math.round(Number(q.wt)) : 0,
            rang: q.wr === "deps" ? "deps" : q.wr ? "timer" : "",
            key,
            pos: typeof q.p === "string" && ORDER_KEY.test(q.p) ? q.p : "",
            addedAt: Number(q.added) > 0 ? Math.round(Number(q.added)) : 0,
            sess: Number.isFinite(Number(q.sess)) ? Math.round(Number(q.sess)) : 0,
          },
          wb: done ? [] : (Array.isArray(q.wb) ? q.wb : []).filter((x): x is string => typeof x === "string"),
          wq: done ? [] : (Array.isArray(q.wq) ? q.wq : typeof q.wq === "string" ? [q.wq] : []).filter(
            (x): x is string => typeof x === "string"
          ),
        });
      });
      for (const { row, wb, wq } of mine) {
        out.tasks.push(row);
        const had = new Set<string>();
        for (const blockerId of [...wb.filter((b) => openIds.has(b)), ...wq.map((t) => byText.get(lower(t)))]) {
          if (!blockerId || blockerId === row.id || had.has(blockerId)) continue;
          had.add(blockerId);
          out.links.push({ taskId: row.id, blockerId });
        }
      }
    });
  }
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const linkKey = (l: LinkRow) => `${l.taskId}>${l.blockerId}`;
/** Every row type is written with its keys in one fixed order, so two rows
 *  holding the same values compare equal as text. */
const ORDER = {
  saves: ["id", "game", "key", "name", "pos", "current"],
  islands: ["id", "saveId", "name", "region", "pos"],
  tasks: ["id", "saveId", "islandId", "text", "note", "state", "waitNote", "timerAt", "rang", "key", "pos", "addedAt", "sess"],
} as const;
const tidy = <T extends object>(r: T, keys: readonly string[]): T =>
  Object.fromEntries(keys.map((k) => [k, (r as Obj)[k]])) as T;

/** The difference between what the tables hold and what they should. */
export function changesFor(have: Tables, want: Tables): Changes {
  const part = <T extends { id: string }>(h: T[], w: T[], keys: readonly string[]) => {
    const hm = new Map(h.map((r) => [r.id, tidy(r, keys)]));
    const add: T[] = [];
    const set: T[] = [];
    for (const raw of w) {
      const r = tidy(raw, keys);
      const o = hm.get(r.id);
      if (!o) add.push(r);
      else if (!same(o, r)) set.push(r);
      hm.delete(r.id);
    }
    return { add, set, del: [...hm.keys()] };
  };
  const hl = new Map((have.links || []).map((l) => [linkKey(l), l]));
  const addL: LinkRow[] = [];
  for (const l of want.links || []) {
    if (!hl.delete(linkKey(l))) addL.push({ taskId: l.taskId, blockerId: l.blockerId });
  }
  return {
    saves: part(have.saves || [], want.saves || [], ORDER.saves),
    islands: part(have.islands || [], want.islands || [], ORDER.islands),
    tasks: part(have.tasks || [], want.tasks || [], ORDER.tasks),
    links: { add: addL, del: [...hl.values()] },
  };
}
export const changeCount = (c: Changes) =>
  [c.saves, c.islands, c.tasks].reduce((n, p) => n + p.add.length + p.set.length + p.del.length, 0) +
  c.links.add.length + c.links.del.length;

/** Bring the tables in line with the blob — only what differs is written, so
 *  ticking one task is one row. Returns what the blob holds. */
export async function mirrorSkeleton(b: SkeletonBackend, blob: unknown): Promise<Skeleton> {
  const sk = skeletonOf(blob);
  const c = changesFor(await b.read(), sk);
  if (changeCount(c)) await b.apply(c);
  return sk;
}

export interface SkeletonCheck {
  /** The tables hold exactly what the blob says. */
  ok: boolean;
  saves: number;
  islands: number;
  tasks: number;
  links: number;
  waiting: string[];
  /** What differs, in words — empty when ok. */
  diffs: string[];
}

/** Read the tables back and compare them with the blob. */
export async function compareSkeleton(b: SkeletonBackend, blob: unknown): Promise<SkeletonCheck> {
  const want = skeletonOf(blob);
  const have = await b.read();
  const c = changesFor(have, want);
  const diffs: string[] = [];
  const say = <T extends { id: string }>(what: string, p: { add: T[]; set: T[]; del: string[] }, h: T[], name: (r: T) => string) => {
    const hm = new Map(h.map((r) => [r.id, r]));
    for (const r of p.add) diffs.push(`${what} “${name(r)}” is not in the tables`);
    for (const r of p.set) diffs.push(`${what} “${name(r)}” differs from its row`);
    for (const id of p.del) diffs.push(`${what} “${hm.has(id) ? name(hm.get(id)!) : id}” is in the tables but not in the save`);
  };
  say("Save", c.saves, have.saves || [], (r) => r.name);
  say("Island", c.islands, have.islands || [], (r) => r.name);
  say("Task", c.tasks, have.tasks || [], (r) => r.text);
  const text = new Map([...(have.tasks || []), ...want.tasks].map((t) => [t.id, t.text]));
  for (const l of c.links.add) diffs.push(`“${text.get(l.taskId)}” waiting on “${text.get(l.blockerId)}” is not in the tables`);
  for (const l of c.links.del) diffs.push(`“${text.get(l.taskId) ?? l.taskId}” waiting on “${text.get(l.blockerId) ?? l.blockerId}” is in the tables but not in the save`);
  return {
    ok: !diffs.length,
    saves: (have.saves || []).length,
    islands: (have.islands || []).length,
    tasks: (have.tasks || []).length,
    links: (have.links || []).length,
    waiting: want.waiting,
    diffs,
  };
}
