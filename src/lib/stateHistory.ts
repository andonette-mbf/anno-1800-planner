// Sync safety + save history (build 196). The rules live here, over a small
// storage interface, so the API routes (Prisma) and tests/sync.test.mjs (an
// in-memory backend) run the very same code. No imports on purpose.
//
// Three rules:
//  1. A write names the copy it was based on (`base`, the row's updatedAt the
//     device last saw). If the row has moved on since, the write is REFUSED
//     (409) — an out-of-date device can no longer replace a newer save.
//  2. Before a session's first write the outgoing copy is kept as a version —
//     at most one per SNAP_EVERY_MS, so typing does not fill the table.
//  3. Nothing is replaced without a copy: a device that loses rule 1 sends its
//     own copy to be set aside, and a restore keeps what it replaces.

export const SNAP_EVERY_MS = 10 * 60 * 1000;
export const KEEP: Record<string, number> = { auto: 60, aside: 10, restore: 10 };

export interface StateRow {
  data: unknown;
  updatedAt: number;
  needsMigration?: boolean;
}
export interface VersionMeta {
  id: number;
  kind: string;
  note: string;
  at: number;
}
export type Snapshot = Omit<VersionMeta, "id"> & { data: unknown };
export interface StateBackend {
  row(): Promise<StateRow | null>;
  prepareRestore?(data: unknown): unknown;
  /** Atomically replace only the version read (null means first insert).
   *  Return null on conflict. Only the winning write keeps a snapshot. */
  write(data: unknown, expected: number | null, snapshot?: Snapshot): Promise<number | null>;
  /** When the newest version of this kind was stored, or null. */
  latest(kind: string): Promise<number | null>;
  add(v: Snapshot): Promise<void>;
  /** Drop all but the newest `keep` versions of this kind. */
  prune(kind: string, keep: number): Promise<void>;
  list(): Promise<VersionMeta[]>;
  get(id: number): Promise<(VersionMeta & { data: unknown }) | null>;
}

interface Reply {
  status: number;
  json: Record<string, unknown>;
}

/** "1800: 6 islands, 14 open tasks" — what a version held, for the list. */
export function summarize(blob: unknown): string {
  const one = (d: unknown): [number, number] => {
    const o = (d || {}) as { islands?: unknown; quests?: unknown };
    const islands = Array.isArray(o.islands) ? o.islands.length : 0;
    const open = Array.isArray(o.quests)
      ? o.quests.filter((q) => q && !(q as { done?: boolean }).done).length
      : 0;
    return [islands, open];
  };
  const say = (label: string, [i, t]: [number, number]) =>
    `${label}${i} island${i === 1 ? "" : "s"}, ${t} open task${t === 1 ? "" : "s"}`;
  const b = (blob || {}) as { saves?: Record<string, { cur?: string; data?: Record<string, unknown> }> };
  const parts: string[] = [];
  if (b.saves && typeof b.saves === "object") {
    for (const [game, gs] of Object.entries(b.saves)) {
      const data = gs?.data || {};
      const n = one(data[gs?.cur ?? ""] ?? Object.values(data)[0]);
      if (n[0] || n[1]) parts.push(say(game.replace(/^anno/, "") + ": ", n));
    }
  } else {
    const n = one(blob);
    if (n[0] || n[1]) parts.push(say("", n));
  }
  return parts.join(" · ") || "empty";
}

function snapshot(kind: string, data: unknown, at: number): Snapshot {
  return { data, kind, note: summarize(data), at };
}

export async function keep(b: Pick<StateBackend, "add" | "prune">, v: Snapshot) {
  const { kind } = v;
  await b.add(v);
  await b.prune(kind, KEEP[kind] ?? 10);
}

async function replace(b: StateBackend, row: StateRow | null, data: unknown, version?: Snapshot): Promise<Reply> {
  const updatedAt = await b.write(data, row?.updatedAt ?? null, version);
  if (updatedAt === null)
    return { status: 409, json: { error: "stale", updatedAt: (await b.row())?.updatedAt ?? 0 } };
  return { status: 200, json: { updatedAt } };
}

export async function putState(
  b: StateBackend,
  body: { data?: unknown; base?: unknown },
  now = Date.now()
): Promise<Reply> {
  const { data, base } = body;
  if (!data || typeof data !== "object") return { status: 400, json: { error: "bad body" } };
  const row = await b.row();
  // A client from before build 196 sends no base and is let through, as ever.
  if (row && typeof base === "number" && row.updatedAt !== base)
    return { status: 409, json: { error: "stale", updatedAt: row.updatedAt } };
  let version: Snapshot | undefined;
  if (row?.needsMigration) {
    version = snapshot("migration", row.data, row.updatedAt);
  } else if (row) {
    // History must never cost a save: if the table is missing (a schema push
    // that failed), carry on and write.
    try {
      const last = await b.latest("auto");
      if (last === null || now - last >= SNAP_EVERY_MS) version = snapshot("auto", row.data, row.updatedAt);
    } catch (e) {
      console.error("state history skipped:", (e as Error).message);
    }
  }
  return replace(b, row, data, version);
}

/** A device's unsaved copy that is about to give way to a newer server one. */
export async function setAside(b: StateBackend, data: unknown, now = Date.now()): Promise<Reply> {
  if (!data || typeof data !== "object") return { status: 400, json: { error: "bad body" } };
  await keep(b, snapshot("aside", data, now));
  return { status: 200, json: { ok: true } };
}

/** Make a kept version the live copy — keeping the one it replaces. */
export async function restoreVersion(b: StateBackend, id: number, base?: number): Promise<Reply> {
  const v = await b.get(id);
  if (!v) return { status: 404, json: { error: "no such version" } };
  const row = await b.row();
  if (base !== undefined && (row?.updatedAt ?? 0) !== base)
    return { status: 409, json: { error: "stale", updatedAt: row?.updatedAt ?? 0 } };
  const data = b.prepareRestore ? b.prepareRestore(v.data) : v.data;
  const result = await replace(b, row, data, row ? snapshot("restore", row.data, row.updatedAt) : undefined);
  if (result.status === 200) result.json.data = data;
  return result;
}
