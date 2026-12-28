import type { Prisma, PrismaClient } from "@prisma/client";
import { isDeepStrictEqual } from "node:util";
import { joinTasks, splitTasks, storedInTables, upgradeRestore } from "./taskStorage";
import { keep, type StateBackend } from "./stateHistory";
import { changesFor, compareSkeleton, type Changes, type SkeletonBackend, type TaskRow } from "./skeleton";

/** Apply changes inside the same transaction as the version check. */
export function transactionTables(db: Prisma.TransactionClient): SkeletonBackend {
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
      const queries = [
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
      ];
      for (const query of queries) await query;
    },
  };
}

export function skeletonBackend(db: PrismaClient): SkeletonBackend {
  return {
    read: () => transactionTables(db).read(),
    apply: (changes) => db.$transaction(tx => transactionTables(tx).apply(changes)),
  };
}

// Read the document, rows and links at one point in time. The old repair
// endpoint must never copy empty task lists over the authoritative rows.
export function checkTables(db: PrismaClient) {
  return db.$transaction(async tx => {
    const row = await tx.companionState.findUnique({ where: { id: 1 } });
    const backend = transactionTables(tx);
    const tables = await backend.read();
    const relational = storedInTables(row?.data);
    const full = relational ? joinTasks(row!.data, tables) : row?.data;
    return { ...await compareSkeleton({ ...backend, read: async () => tables }, full), relational };
  }, { isolationLevel: "RepeatableRead" });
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
    prepareRestore: upgradeRestore,
    async row() {
      return db.$transaction(async tx => {
        const r = await tx.companionState.findUnique({ where: { id: 1 } });
        if (!r) return null;
        const relational = storedInTables(r.data);
        const data = relational ? joinTasks(r.data, await transactionTables(tx).read()) : r.data;
        return { data, updatedAt: r.updatedAt.getTime(), ...(!relational && { needsMigration: true }) };
      }, { isolationLevel: "RepeatableRead" });
    },
    async write(data, expected, version) {
      const { compact, tables } = splitTasks(data);
      const next = Math.max(Date.now(), (expected ?? 0) + 1);
      const updatedAt = new Date(next);
      const commit = (withHistory: boolean) => db.$transaction(async tx => {
        const current = expected === null ? null : await tx.companionState.findUnique({ where: { id: 1 } });
        // A task-only edit advances the version without rewriting other data.
        const result = expected === null
          ? await tx.companionState.createMany({ data: [{ id: 1, data: compact, updatedAt }], skipDuplicates: true })
          : await tx.companionState.updateMany({
              where: { id: 1, updatedAt: new Date(expected) },
              data: isDeepStrictEqual(current?.data, compact) ? { updatedAt } : { updatedAt, data: compact },
            });
        if (!result.count) return null;
        const backend = transactionTables(tx);
        await backend.apply(changesFor(await backend.read(), tables));
        if (version && withHistory) await keep(historyWriter(tx), version);
        return next;
      }, { timeout: 30000 });
      try {
        return await commit(true);
      } catch (e) {
        // A failed auto snapshot can be skipped. Never skip the version
        // check, task writes, migration snapshot or restore's undo copy.
        if (version?.kind !== "auto") throw e;
        console.error("state history transaction failed:", (e as Error).message);
        return commit(false);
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
