// npm run test:sync-db — requires local Postgres binaries on PATH.
// Use a disposable cluster, never the app's configured database.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const root = fileURLToPath(new URL("../", import.meta.url));
const run = (cmd, args, env = process.env) => execFileSync(cmd, args, { cwd: root, env, stdio: "inherit" });
run("npx", ["tsc", "src/lib/stateDb.ts", "--outDir", "tests/build", "--rootDir", "src/lib",
  "--module", "commonjs", "--target", "es2020", "--esModuleInterop", "--skipLibCheck"]);
const { prismaBackend, checkTables } = await import("./build/stateDb.js");
const { putState, restoreVersion } = await import("./build/stateHistory.js");
const dir = mkdtempSync(path.join(tmpdir(), "anno-sync-"));
const cluster = path.join(dir, "pg");
const url = "postgresql://postgres@localhost/postgres?host=" + encodeURIComponent(dir);
let started = false;
try {
  run("initdb", ["-D", cluster, "-U", "postgres", "-A", "trust", "--no-locale", "-E", "UTF8"]);
  run("pg_ctl", ["-D", cluster, "-l", path.join(dir, "log"), "-o", `-k '${dir}' -h ''`, "-w", "start"]);
  started = true;
  run("npx", ["prisma", "db", "push", "--skip-generate"], {
    ...process.env, DATABASE_URL: url, DATABASE_URL_UNPOOLED: url, POSTGRES_PRISMA_URL: url,
  });
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    const backend = prismaBackend(db);
    // Hold both callers at the read so even a fast local DB exercises the race.
    async function race(left, right) {
      let release;
      const barrier = new Promise(resolve => { release = resolve; });
      let reads = 0;
      const pair = { ...backend, async row() {
        const row = await backend.row();
        if (++reads === 2) release();
        await barrier;
        return row;
      }};
      const results = await Promise.all([left(pair), right(pair)]);
      assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
      const live = await backend.row();
      for (const result of results) assert.equal(result.json.updatedAt, live.updatedAt);
      assert.equal(live.data.device, results.findIndex(r => r.status === 200));
      assert.deepEqual(live.data, payload(live.data.device));
      return live;
    }
    const payload = device => {
      const quests = [{ id: "ttask001", t: "Edit " + device, p: "1000", added: 5, sess: 0, done: false }];
      return { device, quests, saves: { anno1800: {
        list: [{ id: "", name: "Main" }], cur: "", data: { "": { quests } },
      } } };
    };
    const save = (base, device) => b => putState(b, { base, data: payload(device) });
    const first = await race(save(0, 0), save(0, 1));
    assert.equal((await backend.list()).length, 0);
    const second = await race(save(first.updatedAt, 0), save(first.updatedAt, 1));
    const versions = await backend.list();
    assert.equal(versions.length, 1);
    assert.deepEqual((await backend.get(versions[0].id)).data, first.data);
    const restore = b => restoreVersion(b, versions[0].id);
    const edit = save(second.updatedAt, 1 - first.data.device);
    await race(...(first.data.device === 0 ? [restore, edit] : [edit, restore]));
    // A clock ahead of the writer must still produce a fresh token.
    const ahead = Date.now() + 60000;
    await db.companionState.update({ where: { id: 1 }, data: { updatedAt: new Date(ahead) } });
    assert.equal((await save(ahead, 1)(backend)).json.updatedAt, ahead + 1);
    // A pre-2d save with a named playthrough, a waiting task, a second
    // game and a stale mirror. First write must use the document, then
    // subsequent reads must use task rows, including links and timers.
    const q = [
      { id: "ttask002", t: "Port: Bakery", done: false, added: 17, sess: 2, note: "Recipe", p: "1000", k: "build|iport123|bakery" },
      { id: "ttask003", t: "Ship", done: false, added: 21, sess: 3, p: "2000", w: true, wb: ["ttask002"], wt: 2000000000000, wn: "wait" },
      { id: "ttask004", t: "Planks", done: true, added: 0, sess: 0, p: "3000" },
    ];
    const slot = { quests: q, islands: ["Port"], islandSetups: { Port: { id: "iport123" } } };
    const rome = { quests: [{ id: "trome123", p: "1000", t: "Granite", done: false, wr: "deps", added: 0, sess: 1 }] };
    const full = { ...slot, g117: rome, saves: {
      anno1800: { list: [{ id: "s1", name: "Sybil Goode" }], cur: "s1", data: { s1: slot } },
      anno117: { list: [{ id: "", name: "Main" }], cur: "", data: { "": rome } },
    }};
    await db.companionState.update({ where: { id: 1 }, data: { data: full } });
    const legacy = await backend.row();
    assert.deepEqual(legacy.data, full);
    const migrated = await putState(backend, { base: legacy.updatedAt, data: full });
    assert.equal(migrated.status, 200);
    const raw = async () => (await db.companionState.findUniqueOrThrow({ where: { id: 1 } })).data;
    const compact = await raw();
    assert(!JSON.stringify(compact).includes('"quests"'));
    assert.equal(compact.taskStorage, "postgres-v1");
    assert.deepEqual((await backend.row()).data, full);
    assert.deepEqual((await db.stateVersion.findFirstOrThrow({ where: { kind: "migration" } })).data, full);
    assert.equal((await checkTables(db)).ok, true);
    const unchanged = await db.task.findUniqueOrThrow({ where: { id: "ttask003" } });
    await db.task.update({ where: { id: "ttask002" }, data: { text: "From SQL" } });
    const fromSQL = await backend.row();
    assert.equal(fromSQL.data.quests[0].t, "From SQL");
    assert.equal(fromSQL.data.saves.anno1800.data.s1.quests[0].t, "From SQL");
    const editOne = structuredClone(full);
    editOne.quests[0].t = "Revised";
    await putState(backend, { base: fromSQL.updatedAt, data: editOne });
    assert.deepEqual(await db.task.findUnique({ where: { id: "ttask003" } }), unchanged);
    assert.deepEqual(await raw(), compact);
    const current = await backend.row();
    assert.deepEqual(current.data, editOne);
    assert.equal((await putState(backend, { base: legacy.updatedAt, data: full })).status, 409);
    const invalid = structuredClone(full);
    invalid.quests[0].id = invalid.quests[1].id;
    await assert.rejects(putState(backend, { base: current.updatedAt, data: invalid }), /duplicate/);
    await assert.rejects(putState(backend, { base: current.updatedAt, data: compact }), /complete save/);
    await db.$executeRaw`ALTER TABLE "Task" ADD CONSTRAINT reject_edit CHECK (text <> 'Port: Bakery') NOT VALID`;
    await assert.rejects(putState(backend, { base: current.updatedAt, data: full }), /reject_edit/);
    assert.deepEqual(await backend.row(), current);
    await db.$executeRaw`ALTER TABLE "Task" DROP CONSTRAINT reject_edit`;
    const migration = await db.stateVersion.findFirstOrThrow({ where: { kind: "migration" } });
    assert.deepEqual((await restoreVersion(backend, migration.id)).json.data, full);
    assert.deepEqual((await backend.row()).data, full);
    const undo = await db.stateVersion.findFirstOrThrow({ where: { kind: "restore" }, orderBy: { id: "desc" } });
    assert.deepEqual(undo.data, editOne);
    const cleared = structuredClone(full);
    cleared.quests.splice(0);
    await putState(backend, { data: cleared, base: (await backend.row()).updatedAt });
    assert.equal(await db.taskLink.count(), 0);
    assert.equal(await db.task.count(), 1);
    assert.deepEqual((await backend.row()).data, cleared);
    await restoreVersion(backend, migration.id);
    assert.deepEqual((await backend.row()).data, full);
    console.log("Postgres task migration, isolation, rollback, deletion and restore passed");
    // Refuse new snapshots. A restore must roll back, while a normal save
    // can still advance the version with the original write condition.
    await db.$executeRaw`ALTER TABLE "StateVersion" ADD CONSTRAINT reject_new CHECK (false) NOT VALID`;
    const before = await backend.row();
    await assert.rejects(restore(backend), /reject_new/);
    assert.deepEqual(await backend.row(), before);
    await db.stateVersion.deleteMany();
    const errors = [];
    const log = console.error;
    try {
      console.error = (...args) => errors.push(args.join(" "));
      assert.equal((await save(before.updatedAt, 0)(backend)).status, 200);
    } finally {
      console.error = log;
    }
    assert.match(errors.join(" "), /reject_new/);
    assert.equal((await backend.row()).data.device, 0);
    console.log("Postgres sync races, monotonic versions and history failures passed");
  } finally {
    await db.$disconnect();
  }
} finally {
  if (started) run("pg_ctl", ["-D", cluster, "-m", "fast", "-w", "stop"]);
  rmSync(dir, { recursive: true, force: true });
}
