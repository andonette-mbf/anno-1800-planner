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
const { prismaBackend } = await import("./build/stateDb.js");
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
      return live;
    }
    const save = (base, device) => b => putState(b, { base, data: { device } });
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
