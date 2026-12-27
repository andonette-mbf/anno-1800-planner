import type { PrismaClient } from "@prisma/client";
import type { StateBackend } from "./stateHistory";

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
