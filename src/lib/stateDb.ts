import type { PrismaClient } from "@prisma/client";
import type { StateBackend } from "./stateHistory";
import { mirrorSkeleton, type SkeletonBackend } from "./skeleton";

/** skeleton.ts's storage, on the real database (M14 stage 1). One batch
 *  transaction: rows are matched by id, so a renamed island keeps its row. */
export function skeletonBackend(db: PrismaClient): SkeletonBackend {
  return {
    async read() {
      const [saves, islands] = await Promise.all([
        db.save.findMany({ orderBy: [{ game: "asc" }, { pos: "asc" }] }),
        db.island.findMany({ orderBy: [{ saveId: "asc" }, { pos: "asc" }] }),
      ]);
      return {
        saves: saves.map(({ id, game, key, name, pos, current }) => ({ id, game, key, name, pos, current })),
        islands: islands.map(({ id, saveId, name, region, pos }) => ({ id, saveId, name, region, pos })),
      };
    },
    async replace({ saves, islands }) {
      await db.$transaction([
        // Islands first: one whose save is going, or which moved save, must
        // not be caught by the cascade below.
        db.island.deleteMany({ where: { id: { notIn: islands.map((i) => i.id) } } }),
        db.save.deleteMany({ where: { id: { notIn: saves.map((s) => s.id) } } }),
        ...saves.map(({ id, ...rest }) =>
          db.save.upsert({ where: { id }, create: { id, ...rest }, update: rest })
        ),
        ...islands.map(({ id, ...rest }) =>
          db.island.upsert({ where: { id }, create: { id, ...rest }, update: rest })
        ),
      ]);
    },
  };
}

/** Keep the skeleton tables in step with a blob that was just written. Never
 *  costs a save: a missing table (a schema push that has not run) is logged. */
export async function mirrorQuietly(db: PrismaClient, blob: unknown) {
  try {
    await mirrorSkeleton(skeletonBackend(db), blob);
  } catch (e) {
    console.error("skeleton mirror skipped:", (e as Error).message);
  }
}

/** stateHistory.ts's storage, on the real database. */
export function prismaBackend(db: PrismaClient): StateBackend {
  const meta = (v: { id: number; kind: string; note: string; at: Date }) => ({
    id: v.id,
    kind: v.kind,
    note: v.note,
    at: v.at.getTime(),
  });
  return {
    async row() {
      const r = await db.companionState.findUnique({ where: { id: 1 } });
      return r ? { data: r.data, updatedAt: r.updatedAt.getTime() } : null;
    },
    async write(data) {
      const r = await db.companionState.upsert({
        where: { id: 1 },
        create: { id: 1, data: data as object },
        update: { data: data as object },
      });
      return r.updatedAt.getTime();
    },
    async latest(kind) {
      const v = await db.stateVersion.findFirst({
        where: { kind },
        orderBy: { id: "desc" },
        select: { createdAt: true },
      });
      return v ? v.createdAt.getTime() : null;
    },
    async add(v) {
      await db.stateVersion.create({
        data: { data: v.data as object, kind: v.kind, note: v.note, at: new Date(v.at) },
      });
    },
    async prune(kind, keep) {
      const old = await db.stateVersion.findMany({
        where: { kind },
        orderBy: { id: "desc" },
        skip: keep,
        select: { id: true },
      });
      if (old.length)
        await db.stateVersion.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    },
    async list() {
      const vs = await db.stateVersion.findMany({
        orderBy: { id: "desc" },
        take: 100,
        select: { id: true, kind: true, note: true, at: true },
      });
      return vs.map(meta);
    },
    async get(id) {
      const v = await db.stateVersion.findUnique({ where: { id } });
      return v ? { ...meta(v), data: v.data } : null;
    },
  };
}
