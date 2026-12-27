// M14 stage 1 — the skeleton: a row per save game and per island, each with a
// permanent id, kept beside the synced blob. The rules live here over a small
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
export interface Skeleton {
  saves: SaveRow[];
  islands: IslandRow[];
  /** Islands left out, as "Save name: Island" — no id yet (the app gives one
   *  the next time that save is opened), or an id another island already has. */
  waiting: string[];
}
export interface SkeletonBackend {
  read(): Promise<{ saves: SaveRow[]; islands: IslandRow[] }>;
  /** Bring the tables in line with `sk`: add, update by id, remove the rest. */
  replace(sk: { saves: SaveRow[]; islands: IslandRow[] }): Promise<void>;
}

const ISLAND_ID = /^i[a-z0-9]{6,24}$/;
type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});

/** The saves and islands a synced blob holds. A blob from before `saves`
 *  existed has one save per legacy slot: the top level is Anno 1800's, `g117`
 *  Anno 117's. */
export function skeletonOf(blob: unknown): Skeleton {
  const b = obj(blob);
  const out: Skeleton = { saves: [], islands: [], waiting: [] };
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
      (Array.isArray(d.islands) ? d.islands : []).forEach((n, ipos) => {
        if (typeof n !== "string") return;
        const id = obj(setups[n]).id;
        if (typeof id !== "string" || !ISLAND_ID.test(id) || seen.has(id)) {
          out.waiting.push(`${s.name}: ${n}`);
          return;
        }
        seen.add(id);
        out.islands.push({
          id,
          saveId,
          name: n,
          region: typeof regions[n] === "string" ? (regions[n] as string) : "",
          pos: ipos,
        });
      });
    });
  }
  return out;
}

/** Bring the tables in line with the blob. Returns what was written. */
export async function mirrorSkeleton(b: SkeletonBackend, blob: unknown): Promise<Skeleton> {
  const sk = skeletonOf(blob);
  await b.replace({ saves: sk.saves, islands: sk.islands });
  return sk;
}

export interface SkeletonCheck {
  /** The tables hold exactly what the blob says. */
  ok: boolean;
  saves: number;
  islands: number;
  waiting: string[];
  /** What differs, in words — empty when ok. */
  diffs: string[];
}

/** Read the tables back and compare them with the blob. */
export async function compareSkeleton(b: SkeletonBackend, blob: unknown): Promise<SkeletonCheck> {
  const want = skeletonOf(blob);
  const have = await b.read();
  const diffs: string[] = [];
  const cmp = <T extends { id: string }>(what: string, w: T[], h: T[], say: (r: T) => string, same: (a: T, b: T) => boolean) => {
    const hm = new Map(h.map((r) => [r.id, r]));
    for (const r of w) {
      const o = hm.get(r.id);
      if (!o) diffs.push(`${what} “${say(r)}” is not in the tables`);
      else if (!same(r, o)) diffs.push(`${what} “${say(r)}” differs (tables have “${say(o)}”)`);
      hm.delete(r.id);
    }
    for (const o of hm.values()) diffs.push(`${what} “${say(o)}” is in the tables but not in the save`);
  };
  cmp("Save", want.saves, have.saves, (r) => r.name,
    (a, c) => a.game === c.game && a.key === c.key && a.name === c.name && a.pos === c.pos && a.current === c.current);
  cmp("Island", want.islands, have.islands, (r) => r.name,
    (a, c) => a.saveId === c.saveId && a.name === c.name && a.region === c.region && a.pos === c.pos);
  return { ok: !diffs.length, saves: have.saves.length, islands: have.islands.length, waiting: want.waiting, diffs };
}
