import type { Prisma, PrismaClient } from "@prisma/client";
import { keep, type StateBackend } from "./stateHistory";
import { mirrorSkeleton, type Changes, type SkeletonBackend, type TaskRow } from "./skeleton";

/** skeleton.ts's storage, on the real database (M14 stages 1–2). The changes
 *  go in as ONE batch transaction, in an order the foreign keys allow: remove
 *  from the leaves inward, then add from the roots outward. */
export function skeletonBackend(db: PrismaClient): SkeletonBackend {
  const ms = (d: Date | null) => (d ? d.getTime() : 0);
  const date = (n: number) => (n > 0 ? new Date(n) : null);
  const task = ({ timerAt, addedAt, ...rest }: TaskRow) => ({
    ...rest,
    timerAt: date(timerAt),
    addedAt: date(addedAt),
  });
  return {
    async read() {
      const [saves, islands, tasks, links] = await Promise.all([
        db.save.findMany(),
        db.island.findMany(),
        db.task.findMany(),
        db.taskLink.findMany(),
      ]);
      return {
        saves: saves.map(({ id, game, key, name, pos, current }) => ({ id, game, key, name, pos, current })),
        islands: islands.map(({ id, saveId, name, region, pos }) => ({ id, saveId, name, region, pos })),
        tasks: tasks.map((t) => ({
          id: t.id,
          saveId: t.saveId,
          islandId: t.islandId,
          text: t.text,
          note: t.note,
          state: t.state as TaskRow["state"],
          waitNote: t.waitNote,
          timerAt: ms(t.timerAt),
          rang: t.rang,
          key: t.key,
          pos: t.pos,
          addedAt: ms(t.addedAt),
          sess: t.sess,
        })),
        links: links.map(({ taskId, blockerId }) => ({ taskId, blockerId })),
      };
    },
    async apply(c: Changes) {
      const some = <T,>(rows: T[], q: () => unknown) => (rows.length ? [q()] : []);
      // Parents are removed LAST: a row that moved to another save in this
      // same write must already have moved before its old save's cascade runs.
      await db.$transaction([
        ...c.links.del.map((l) => db.taskLink.deleteMany({ where: { taskId: l.taskId, blockerId: l.blockerId } })),
        ...some(c.tasks.del, () => db.task.deleteMany({ where: { id: { in: c.tasks.del } } })),
        ...some(c.islands.del, () => db.island.deleteMany({ where: { id: { in: c.islands.del } } })),
        ...some(c.saves.add, () => db.save.createMany({ data: c.saves.add })),
        ...c.saves.set.map(({ id, ...rest }) => db.save.update({ where: { id }, data: rest })),
        ...some(c.islands.add, () => db.island.createMany({ data: c.islands.add })),
        ...c.islands.set.map(({ id, ...rest }) => db.island.update({ where: { id }, data: rest })),
        ...some(c.tasks.add, () => db.task.createMany({ data: c.tasks.add.map(task) })),
        ...c.tasks.set.map((t) => {
          const { id, ...rest } = task(t);
          return db.task.update({ where: { id }, data: rest });
        }),
        ...some(c.saves.del, () => db.save.deleteMany({ where: { id: { in: c.saves.del } } })),
        ...some(c.links.add, () => db.taskLink.createMany({ data: c.links.add, skipDuplicates: true })),
      ] as never);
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

function historyWriter(db: Prisma.TransactionClient): Pick<StateBackend, "add" | "prune"> {
  return {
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
  };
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
    async write(data, expected, version) {
      // updatedAt is also the client's version token. Advance even when two
      // saves land in one millisecond or the server clock moves backwards.
      const next = Math.max(Date.now(), (expected ?? 0) + 1);
      const values = { data: data as object, updatedAt: new Date(next) };
      const swap = async (tx: Prisma.TransactionClient) => {
        const result = expected === null
          ? await tx.companionState.createMany({ data: [{ id: 1, ...values }], skipDuplicates: true })
          : await tx.companionState.updateMany({
              where: { id: 1, updatedAt: new Date(expected) },
              data: values,
            });
        return result.count === 1 ? next : null;
      };
      if (!version) return swap(db);
      try {
        return await db.$transaction(async (tx) => {
          const saved = await swap(tx);
          if (saved !== null) await keep(historyWriter(tx), version);
          return saved;
        });
      } catch (e) {
        // Restore requires an undo copy. An automatic backup is best effort.
        // Retry with the SAME condition, so a concurrent winner is still safe.
        if (version.kind !== "auto") throw e;
        console.error("state history transaction failed:", (e as Error).message);
        return swap(db);
      }
    },
    async latest(kind) {
      const v = await db.stateVersion.findFirst({
        where: { kind },
        orderBy: { id: "desc" },
        select: { createdAt: true },
      });
      return v ? v.createdAt.getTime() : null;
    },
    ...historyWriter(db),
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
