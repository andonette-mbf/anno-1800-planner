// M14 stage 1 — the Prisma backend of src/lib/skeleton.ts against a REAL
// Postgres. Not part of the everyday run: it needs a scratch database, never
// the live one.
//
//   SCRATCH_DB_URL=postgresql://… npx prisma db push   (with DATABASE_URL and
//   DATABASE_URL_UNPOOLED set to the same scratch address)
//   SCRATCH_DB_URL=postgresql://… node tests/skeleton-db.test.mjs
//
// It EMPTIES the Save and Island tables it is pointed at, so it refuses any
// address that is not on this machine.
import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const url = process.env.SCRATCH_DB_URL || "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("skeleton-db: set SCRATCH_DB_URL to a Postgres on localhost — skipped.");
  process.exit(0);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
execSync(
  `npx tsc src/lib/stateDb.ts --outDir tests/build --rootDir src/lib --module commonjs --target es2020 --esModuleInterop --skipLibCheck`,
  { cwd: root, stdio: "inherit" }
);
const { PrismaClient } = await import("@prisma/client");
const D = await import(path.join(here, "build", "stateDb.js"));
const K = await import(path.join(here, "build", "skeleton.js"));
const db = new PrismaClient({ datasourceUrl: url });
const b = D.skeletonBackend(db);

const results = [];
const check = (name, cond, detail = "") => results.push({ name, ok: !!cond, detail });
const blob = (islands, saves = [{ id: "", name: "Main" }, { id: "s2", name: "Second" }], tasks = []) => ({
  saves: {
    anno1800: {
      list: saves,
      cur: "",
      data: {
        "": {
          islands: islands.map((i) => i[1]),
          islandRegions: Object.fromEntries(islands.map((i) => [i[1], "ow"])),
          islandSetups: Object.fromEntries(islands.map((i) => [i[1], { id: i[0] }])),
          quests: tasks,
        },
        s2: {
          islands: ["Far"],
          islandSetups: { Far: { id: "ifar00001" } },
          quests: [{ t: "Far: settle", done: false, added: 5, sess: 0, id: "tfar00001" }],
        },
      },
    },
    anno117: { list: [{ id: "", name: "Main" }], cur: "", data: { "": { islands: [] } } },
  },
});

await K.mirrorSkeleton(b, null); // start empty
let one = blob([["iaaa00001", "Crown Falls"], ["ibbb00001", "Ditchwater"]]);
let c = await K.compareSkeleton(b, one);
check("empty tables fail the check", !c.ok && c.saves === 0);
await K.mirrorSkeleton(b, one);
c = await K.compareSkeleton(b, one);
check("copied across and read back equal", c.ok && c.saves === 3 && c.islands === 3, JSON.stringify(c));
await K.mirrorSkeleton(b, one);
check("copying the same thing twice changes nothing", (await K.compareSkeleton(b, one)).ok);
const stamp = (await db.island.findUnique({ where: { id: "ibbb00001" } })).updatedAt.getTime();

// Rename + reorder: same ids.
const two = blob([["ibbb00001", "Wetditch"], ["iaaa00001", "Crown Falls"]]);
await K.mirrorSkeleton(b, two);
const w = await db.island.findUnique({ where: { id: "ibbb00001" } });
check("a rename updates the row it already had", w.name === "Wetditch" && w.pos === 0 && w.updatedAt.getTime() >= stamp, JSON.stringify(w));
check("…and the tables match again", (await K.compareSkeleton(b, two)).ok);

// An island moves to another save's id space / a save is deleted.
const three = blob([["iaaa00001", "Crown Falls"]], [{ id: "", name: "Main" }]);
await K.mirrorSkeleton(b, three);
c = await K.compareSkeleton(b, three);
check("a deleted save and a removed island leave no rows behind", c.ok && c.saves === 2 && c.islands === 1, JSON.stringify(c));
check("…the cascade took the deleted save's island", (await db.island.count({ where: { id: "ifar00001" } })) === 0);

// The same island id turning up under a different save moves the row.
const four = {
  saves: { anno1800: { list: [{ id: "", name: "Main" }, { id: "s9", name: "Nine" }], cur: "s9",
    data: { "": { islands: [] }, s9: { islands: ["Crown Falls"], islandSetups: { "Crown Falls": { id: "iaaa00001" } } } } } },
};
await K.mirrorSkeleton(b, four);
c = await K.compareSkeleton(b, four);
check("an id under another save moves its row there", c.ok && (await db.island.findUnique({ where: { id: "iaaa00001" } })).saveId === "anno1800:s9", JSON.stringify(c));

// --- stage 2: tasks and their links, on the real foreign keys -----------------
{
  const T = (id, t, extra = {}) => ({ t, done: false, added: 1700000000000, sess: 2, ...extra, id });
  const isles = [["iaaa00001", "Crown Falls"], ["ibbb00001", "Ditchwater"]];
  const five = blob(isles, undefined, [
    T("taaa00001", "Crown Falls: get bricks", { note: "why" }),
    T("tbbb00001", "Crown Falls: lay the harbour", { w: true, wq: ["crown falls: GET BRICKS"], wn: "Bricks", wt: 1800000000000 }),
    T("tccc00001", "Buy a clipper", { done: true }),
  ]);
  await K.mirrorSkeleton(b, five);
  c = await K.compareSkeleton(b, five);
  check("tasks and a link copy across and read back equal", c.ok && c.tasks === 4 && c.links === 1, JSON.stringify(c));
  const h = await db.task.findUnique({ where: { id: "tbbb00001" }, include: { waitsOn: true } });
  check("a waiting task's row: island, state, note, timer and what it waits on", h.islandId === "iaaa00001" && h.state === "waiting" && h.waitNote === "Bricks" && h.timerAt.getTime() === 1800000000000 && h.waitsOn[0]?.blockerId === "taaa00001", JSON.stringify(h));
  // Tick the blocker and reword the waiter: two rows change, one link goes.
  const six = blob(isles, undefined, [
    T("tbbb00001", "Crown Falls: lay the long harbour"),
    T("tccc00001", "Buy a clipper", { done: true }),
    T("taaa00001", "Crown Falls: get bricks", { note: "why", done: true }),
  ]);
  await K.mirrorSkeleton(b, six);
  c = await K.compareSkeleton(b, six);
  check("ticking, rewording and reordering are updates to the same rows", c.ok && c.links === 0 && (await db.task.findUnique({ where: { id: "tbbb00001" } })).text === "Crown Falls: lay the long harbour", JSON.stringify(c));
  // Remove the island: the task stays, without an island (ON DELETE SET NULL).
  const seven = blob([["ibbb00001", "Ditchwater"]], undefined, six.saves.anno1800.data[""].quests);
  await K.mirrorSkeleton(b, seven);
  c = await K.compareSkeleton(b, seven);
  check("removing an island leaves its tasks, with no island", c.ok && (await db.task.findUnique({ where: { id: "tbbb00001" } })).islandId === null, JSON.stringify(c));
  // Delete the save: tasks and links go with it.
  await K.mirrorSkeleton(b, five);
  const eight = blob(isles, [{ id: "s2", name: "Second" }]);
  await K.mirrorSkeleton(b, eight);
  c = await K.compareSkeleton(b, eight);
  check("deleting a save removes its tasks and links", c.ok && c.tasks === 1 && c.links === 0, JSON.stringify(c));
}

// --- stage 2b: links by id, keys, and a text order key ------------------------
{
  const T = (id, t, p, extra = {}) => ({ t, done: false, added: 1700000000000, sess: 2, ...extra, p, id });
  const isles = [["iaaa00001", "Crown Falls"], ["ibbb00001", "Ditchwater"]];
  const nine = blob(isles, undefined, [
    T("taaa00001", "Crown Falls: get bricks", "i000"),
    // Reworded by hand: the key, not the words, says whose it is — and which island.
    T("tkkk00001", "the bakery by the docks", "i100", { note: "n", k: "build|ibbb00001|bakery" }),
    T("tbbb00001", "Crown Falls: lay the harbour", "p000", { w: true, wb: ["taaa00001", "tzzz99999"] }),
    T("tccc00001", "Buy a clipper", "x000", { done: true }),
  ]);
  await K.mirrorSkeleton(b, nine);
  c = await K.compareSkeleton(b, nine);
  check("2b: tasks with id links, keys and order keys read back equal", c.ok && c.tasks === 5 && c.links === 1, JSON.stringify(c));
  const k = await db.task.findUnique({ where: { id: "tkkk00001" } });
  check("2b: a keyed task's row carries its key and its island by id", k.key === "build|ibbb00001|bakery" && k.islandId === "ibbb00001" && k.pos === "i100", JSON.stringify(k));
  const order = async () => (await db.task.findMany({ where: { saveId: "anno1800:" }, orderBy: { pos: "asc" } })).map((t) => t.id).join();
  check("2b: ORDER BY pos is the list's order", (await order()) === "taaa00001,tkkk00001,tbbb00001,tccc00001", await order());
  // Tick the first task: it goes to the end with a new key. One row — nothing
  // after it is renumbered.
  const stamps = async () => Object.fromEntries((await db.task.findMany()).map((t) => [t.id, t.updatedAt.getTime()]));
  const was = await stamps();
  await new Promise((r) => setTimeout(r, 15));
  const ten = blob(isles, undefined, [
    T("tkkk00001", "the bakery by the docks", "i100", { note: "n", k: "build|ibbb00001|bakery" }),
    T("tbbb00001", "Crown Falls: lay the harbour", "p000", { w: true }),
    T("tccc00001", "Buy a clipper", "x000", { done: true }),
    T("taaa00001", "Crown Falls: get bricks", "y000", { done: true }),
  ]);
  await K.mirrorSkeleton(b, ten);
  const now = await stamps();
  const written = Object.keys(now).filter((id) => now[id] !== was[id]);
  c = await K.compareSkeleton(b, ten);
  check("2b: ticking a task writes one row — and its waiter's link goes", c.ok && c.links === 0 && written.join() === "taaa00001", written.join());
  check("2b: …and the order still reads off the keys", (await order()) === "tkkk00001,tbbb00001,tccc00001,taaa00001", await order());
}

await K.mirrorSkeleton(b, null);
await db.$disconnect();
let bad = 0;
for (const t of results) {
  console.log(`${t.ok ? "ok  " : "FAIL"} - ${t.name}${t.ok || !t.detail ? "" : `  << ${t.detail}`}`);
  if (!t.ok) bad++;
}
if (bad) process.exit(1);
console.log("\nSKELETON ON POSTGRES VERIFIED");
