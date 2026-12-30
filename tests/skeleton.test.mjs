// M14 stage 1 — permanent ids and the saves/islands tables.
//
// Two halves, both the shipped code: the real AppProviders in jsdom (every
// island gets an id; a copied save gets NEW ones), and src/lib/skeleton.ts
// over an in-memory table standing in for Postgres (the same interface the
// Prisma backend implements): copy across, rename keeps the row, delete
// removes it, and the check says exactly what differs.
import { execSync } from "node:child_process";
import { JSDOM } from "jsdom";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const out = path.join(here, "build");

execSync(
  `npx tsc src/lib/store.tsx src/lib/skeleton.ts src/lib/taskStorage.ts --outDir tests/build --rootDir src/lib --module commonjs ` +
    `--target es2020 --resolveJsonModule --esModuleInterop --skipLibCheck --jsx react-jsx`,
  { cwd: root, stdio: "inherit" }
);

const dom = new JSDOM("<!doctype html><div id=root></div>", { url: "https://x.test/" });
global.IS_REACT_ACT_ENVIRONMENT = true;
global.window = dom.window;
global.document = dom.window.document;
Object.defineProperty(global, "navigator", { value: dom.window.navigator, configurable: true });
global.localStorage = dom.window.localStorage;
dom.window.fetch = () => Promise.reject(new Error("no server"));
global.fetch = dom.window.fetch;

// A save from before ids existed: two islands, one with a setup, one without.
localStorage.setItem("anno_islands", JSON.stringify(["Crown Falls", "Ditchwater"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ "Crown Falls": "ct", Ditchwater: "ow" }));
localStorage.setItem("anno_island_setups", JSON.stringify({ "Crown Falls": { growth: { told: true }, hidePop: true } }));

// …and a second save that is NOT the one showing, plus one in another game.
localStorage.setItem("anno_saves", JSON.stringify([{ id: "", name: "Main" }, { id: "sold", name: "Old run" }]));
localStorage.setItem("anno_islands__sold", JSON.stringify(["Far Isle"]));
// Its tasks are from before stage 2b: a blocker named by its TEXT, and two of
// the app's own tasks with nothing but their wording and note to go by.
localStorage.setItem("anno_quests__sold", JSON.stringify([
  { t: "Far Isle: get bricks", done: false, added: 1, sess: 0 },
  { t: "Far Isle: build 2× Bakery", done: false, added: 2, sess: 0, note: "Added from the island's ledger — record the building on the island and this ticks itself." },
  { t: "Far Isle: reach 50 Farmers", done: false, added: 3, sess: 0, note: "Next unlock — Fish. Build Farmers houses." },
  { t: "Far Isle: lay the harbour", done: false, added: 4, sess: 0, w: true, wq: ["far isle: GET BRICKS"] },
  { t: "Far Isle: old news", done: true, added: 5, sess: 0 },
]));
localStorage.setItem("anno117_islands", JSON.stringify(["Roma"]));

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const S = await import(path.join(out, "store.js"));
const K = await import(path.join(out, "skeleton.js"));

let api = null;
function Probe() {
  api = S.useCompanion();
  return null;
}
const r = createRoot(document.getElementById("root"));
await act(async () => {
  r.render(React.createElement(S.AppProviders, null, React.createElement(Probe)));
});

const results = [];
const check = (name, cond, detail = "") => results.push({ name, ok: !!cond, detail });
const idOf = (n) => api.data.islandSetups?.[n]?.id;
const ID = /^i[a-z0-9]{6,24}$/;

// --- ids in the app -----------------------------------------------------------
check("an island from before ids existed gets one on load", ID.test(idOf("Crown Falls") || "") && ID.test(idOf("Ditchwater") || ""), JSON.stringify(api.data.islandSetups));
check("…two islands, two ids", idOf("Crown Falls") !== idOf("Ditchwater"));
check("…and the rest of its setup is kept", api.data.islandSetups["Crown Falls"].hidePop === true);
check("giving ids is the app's own edit — not an unsaved change of yours", localStorage.getItem("anno_dirty") !== "1", String(localStorage.getItem("anno_dirty")));
{
  const far = JSON.parse(localStorage.getItem("anno_island_setups__sold") || "{}")["Far Isle"]?.id;
  const roma = JSON.parse(localStorage.getItem("anno117_island_setups") || "{}").Roma?.id;
  check("a save that is not showing gets its ids too — nothing waits to be opened", ID.test(far || ""), String(far));
  check("…and so does the other game", ID.test(roma || ""), String(roma));
}
const cf = idOf("Crown Falls");
await act(async () => api.addIsland("Kilnby", [], "ow"));
check("a new island is born with an id", ID.test(idOf("Kilnby") || ""), String(idOf("Kilnby")));
await act(async () => api.setIslandPop("Crown Falls", "farmers", 120));
await act(async () => api.setIslandSetup("Crown Falls", { hidePop: undefined }));
check("an id never changes as the island is edited", idOf("Crown Falls") === cf);
check("…and is written to this browser's storage", JSON.parse(localStorage.getItem("anno_island_setups"))["Crown Falls"].id === cf);
await act(async () => api.removeIsland("Kilnby"));
check("removing an island removes its id", !("Kilnby" in api.data.islandSetups));

// A copied save is a different playthrough: same islands, different rows.
await act(async () => api.duplicateSave("Second run"));
const copyIds = api.data.islands.map(idOf);
check("a duplicated save has the same islands", api.data.islands.join() === "Crown Falls,Ditchwater");
check("…each with a NEW id", copyIds.every((x) => ID.test(x || "")) && !copyIds.includes(cf), copyIds.join());

// --- the tables ---------------------------------------------------------------
// What the server is sent: the blob shape, built here from the app's own state.
const blob = () => ({
  ...JSON.parse(JSON.stringify(api.data)),
  saves: {
    anno1800: {
      list: api.saves,
      cur: api.saveId,
      data: Object.fromEntries(
        api.saves.map((s) => [
          s.id,
          {
            islands: JSON.parse(localStorage.getItem(s.id ? `anno_islands__${s.id}` : "anno_islands") || "[]"),
            islandRegions: JSON.parse(localStorage.getItem(s.id ? `anno_island_regions__${s.id}` : "anno_island_regions") || "{}"),
            islandSetups: JSON.parse(localStorage.getItem(s.id ? `anno_island_setups__${s.id}` : "anno_island_setups") || "{}"),
            quests: JSON.parse(localStorage.getItem(s.id ? `anno_quests__${s.id}` : "anno_quests") || "[]"),
          },
        ])
      ),
    },
  },
});
{
  const { recordPasses } = await import(path.join(out,"taskPriority.js"));
  const { splitTasks, joinTasks } = await import(path.join(out,"taskStorage.js"));
  const older = {t:"Cape mission",id:"tolder123",added:1000,done:false,sess:0};
  const newer = {t:"Newer job",id:"tnewer123",added:5000,done:false,sess:0};
  const before = {...api.data,quests:[older,newer]};
  const next = {...before,quests:[older,{...newer,done:true}]};
  const counted = recordPasses(before,next);
  check("one newer completion counts once",counted.quests[0].passed===1 &&
    recordPasses(counted,{...counted,quests:counted.quests.slice()}).quests[0].passed===1);
  check("a parked task was not passed over",!recordPasses({...before,quests:[{...older,w:true},newer]},next).quests[0].passed);
  const doc = blob();
  const slot = doc.saves.anno1800;
  const fleet = {batch:"tbatch123",after:{name:"Dove",cargo:["Wood"],returnCargo:["Wool"]}};
  slot.data[slot.cur].quests = [counted.quests[0],{...newer,deferredAt:7000,fleet}];
  const {compact,tables} = splitTasks(doc);
  const saved = joinTasks(JSON.parse(JSON.stringify(compact)),tables).saves.anno1800.data[slot.cur];
  check("fleet orders survive the task table round trip",saved.quests.find(t=>t.id===newer.id)?.fleet?.after.returnCargo[0]==="Wool");
  check("queue history and deferrals survive a task table round trip",
    saved.quests.find(t=>t.id===older.id)?.passed===1 && saved.quests.find(t=>t.id===newer.id)?.deferredAt===7000);
}
const { table, backend } = (await import("./skeleton-memory.mjs")).memoryTables();

let c = await K.compareSkeleton(backend, blob());
check("before anything is copied the check says what is missing", !c.ok && c.diffs.filter((x) => /^(Save|Island) /.test(x)).length === 8, JSON.stringify(c));
await K.mirrorSkeleton(backend, blob());
c = await K.compareSkeleton(backend, blob());
check("copied across: three saves, five islands, and the check passes", c.ok && c.saves === 3 && c.islands === 5 && !c.waiting.length, JSON.stringify(c));
const main = table.saves.find((s) => s.key === "");
check("the first save keeps the empty key — its row is “anno1800:”", main?.id === "anno1800:" && main.name === "Main" && main.pos === 0, JSON.stringify(main));
check("the save being played is marked current", table.saves.filter((s) => s.current).map((s) => s.name).join() === "Second run");
const row = (id) => table.islands.find((i) => i.id === id);
check("an island's row carries its name, region, place and save", JSON.stringify(row(cf)) === JSON.stringify({ id: cf, saveId: "anno1800:", name: "Crown Falls", region: "ct", pos: 0 }), JSON.stringify(row(cf)));

// A rename — there is no rename button yet, so do what one would: same id,
// new name, in the blob. The row is the same row.
{
  const b = blob();
  const d = b.saves.anno1800.data[""];
  d.islands = ["Crown Falls", "Wetditch"];
  d.islandSetups.Wetditch = d.islandSetups.Ditchwater;
  delete d.islandSetups.Ditchwater;
  const was = d.islandSetups.Wetditch.id;
  await K.mirrorSkeleton(backend, b);
  check("a renamed island keeps its row — one change, the name", row(was)?.name === "Wetditch" && table.islands.length === 5, JSON.stringify(row(was)));
  // The blob moved on, the tables did not: the check names the difference.
  d.islands = ["Wetditch"];
  c = await K.compareSkeleton(backend, b);
  check("the check names an island the tables still have and the save does not", !c.ok && c.diffs.some((x) => /Crown Falls.*not in the save/.test(x)), c.diffs.join(" / "));
  await K.mirrorSkeleton(backend, b);
  check("a removed island's row goes", !row(cf) && table.islands.length === 4);
  // Deleting a save takes its islands with it.
  b.saves.anno1800.list = b.saves.anno1800.list.filter((s) => s.id === "");
  b.saves.anno1800.cur = "";
  await K.mirrorSkeleton(backend, b);
  c = await K.compareSkeleton(backend, b);
  check("a deleted save takes its islands' rows with it", c.ok && c.saves === 1 && c.islands === 1, JSON.stringify(c));
}

// --- stage 2: tasks ---------------------------------------------------------------
// Back on the app's own state. Every task has an id within a moment of being
// written — whoever wrote it (you, the growth queue, the ledger).
{
  const quests = () => api.data.quests;
  const TID = /^t[a-z0-9]{6,24}$/;
  check("tasks the app wrote itself have ids", quests().length > 0 && quests().every((q) => TID.test(q.id || "")), JSON.stringify(quests().map((q) => [q.t, q.id])));
  await act(async () => api.addQuest("Crown Falls: lay the harbour"));
  await act(async () => api.addQuest("Crown Falls: get bricks"));
  await act(async () => api.addQuest("Buy a clipper"));
  const q = (t) => quests().find((x) => x.t === t);
  const ids = quests().map((x) => x.id);
  check("a typed task gets an id", TID.test(q("Buy a clipper")?.id || ""), JSON.stringify(q("Buy a clipper")));
  check("no two tasks share one", new Set(ids).size === ids.length, ids.join());
  const harbour = q("Crown Falls: lay the harbour").id;
  const bricks = q("Crown Falls: get bricks").id;
  // Reorder, park, reword: the id stays with the task.
  await act(async () => api.addQuestBlocker(quests().findIndex((x) => x.id === harbour), "Crown Falls: get bricks"));
  check("parking a task behind another keeps both ids", q("Crown Falls: lay the harbour")?.id === harbour && q("Crown Falls: lay the harbour").w === true && q("Crown Falls: get bricks")?.id === bricks);

  table.saves = []; table.islands = []; table.tasks = []; table.links = [];
  await K.mirrorSkeleton(backend, blob());
  let c2 = await K.compareSkeleton(backend, blob());
  check("tasks copy across and the check passes", c2.ok && c2.tasks >= 3 && !c2.waiting.length, JSON.stringify({ ...c2, diffs: c2.diffs.slice(0, 3) }));
  const trow = (id) => table.tasks.find((t) => t.id === id);
  const cfNow = idOf("Crown Falls");
  check("a task's row knows its island by id, and that it is waiting", trow(harbour)?.islandId === cfNow && trow(harbour).state === "waiting" && trow(harbour).text === "Crown Falls: lay the harbour", JSON.stringify(trow(harbour)));
  check("a task with no island prefix has none", trow(q("Buy a clipper").id)?.islandId === null);
  check("“waits on” is a link between two ids", table.links.some((l) => l.taskId === harbour && l.blockerId === bricks), JSON.stringify(table.links));

  // One edit, one row: tick the clipper.
  let before = table.writes;
  await act(async () => api.toggleQuest(quests().findIndex((x) => x.t === "Buy a clipper"), true));
  await K.mirrorSkeleton(backend, blob());
  const touched = table.writes - before;
  check("ticking a task marks its row done", trow(q("Buy a clipper").id)?.state === "done");
  check("…and writes ONE row — nothing after it is renumbered (stage 2b)", touched === 1, `${touched} of ${table.tasks.length}`);
  before = table.writes;
  await K.mirrorSkeleton(backend, blob());
  check("saving again with nothing changed writes nothing", table.writes === before);

  // Reword the blocker (stage 2b): the link is the blocker's id in the save
  // as in the tables, so the waiting task is not touched at all.
  const waiter = quests().find((x) => x.id === harbour);
  check("in the save a blocker is the blocking task's id — no text", waiter.wb?.join() === bricks && !waiter.wq, JSON.stringify(waiter));
  before = table.writes;
  await act(async () => api.renameQuest(quests().findIndex((x) => x.id === bricks), "Crown Falls: get 200 bricks"));
  check("rewording a blocker leaves the waiting task alone — the very same object", quests().find((x) => x.id === harbour) === waiter);
  await K.mirrorSkeleton(backend, blob());
  check("rewording a blocker keeps its id and its link", trow(bricks)?.text === "Crown Falls: get 200 bricks" && table.links.some((l) => l.taskId === harbour && l.blockerId === bricks), JSON.stringify([trow(bricks), table.links]));
  check("…and is one row written", table.writes - before === 1, String(table.writes - before));

  // Stage 2b — order is a sortable key, so one move is one row.
  {
    const mineRows = () => table.tasks.filter((t) => t.saveId === "anno1800:" + api.saveId).sort((a, b) => (a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : 0));
    check("the rows sorted by their order key are the list as you see it", mineRows().map((t) => t.id).join() === quests().map((x) => x.id).join(), mineRows().map((t) => t.pos).join(" "));
    const open = quests().filter((x) => !x.done && !x.w);
    before = table.writes;
    await act(async () => api.moveQuestAfter(quests().indexOf(open[0]), quests().indexOf(open[open.length - 1])));
    await K.mirrorSkeleton(backend, blob());
    check("moving a task down the list writes ONE row", table.writes - before === 1 && quests().filter((x) => !x.done && !x.w).pop().id === open[0].id, String(table.writes - before));
    before = table.writes;
    await act(async () => api.addQuest("Polish the bell"));
    await K.mirrorSkeleton(backend, blob());
    check("adding a task writes ONE row", table.writes - before === 1, String(table.writes - before));
    before = table.writes;
    await act(async () => api.setQuestWaiting(quests().findIndex((x) => x.t === "Polish the bell"), true));
    await K.mirrorSkeleton(backend, blob());
    check("parking a task writes ONE row", table.writes - before === 1, String(table.writes - before));
    check("…and the rows still sort into the list's order", mineRows().map((t) => t.id).join() === quests().map((x) => x.id).join(), mineRows().map((t) => t.pos).join(" "));
    c2 = await K.compareSkeleton(backend, blob());
    check("…with the tables in step", c2.ok, c2.diffs.slice(0, 3).join(" / "));
  }
  // A save from before stage 2b — and not the one showing — moved across on load.
  {
    const old = JSON.parse(localStorage.getItem("anno_quests__sold") || "[]");
    const far = JSON.parse(localStorage.getItem("anno_island_setups__sold") || "{}")["Far Isle"]?.id;
    const by = (t) => old.find((x) => x.t === t) || {};
    check("an old save's text blocker became the blocking task's id", by("Far Isle: lay the harbour").wb?.join() === by("Far Isle: get bricks").id && !by("Far Isle: lay the harbour").wq && by("Far Isle: lay the harbour").w === true, JSON.stringify(by("Far Isle: lay the harbour")));
    check("its build task was given its key", by("Far Isle: build 2× Bakery").k === `build|${far}|bakery`, JSON.stringify(by("Far Isle: build 2× Bakery")));
    check("…and its growth task", by("Far Isle: reach 50 Farmers").k === `grow|${far}|`, JSON.stringify(by("Far Isle: reach 50 Farmers")));
    check("a task you typed got none", !("k" in by("Far Isle: get bricks")));
    check("every task got an order key, rising, with gaps where the blocks meet", old.every((x, i) => /^[0-9a-z]{4}$/.test(x.p || "") && (i === 0 || old[i - 1].p < x.p)), old.map((x) => x.p).join(" "));
    const row = table.tasks.find((t) => t.id === by("Far Isle: build 2× Bakery").id);
    check("the table row carries the key and names the island by it", row?.key === `build|${far}|bakery` && row.islandId === far, JSON.stringify(row));
  }

  // Tick the blocker: the waiter comes free, the link goes.
  await act(async () => api.toggleQuest(quests().findIndex((x) => x.id === bricks), true));
  await K.mirrorSkeleton(backend, blob());
  c2 = await K.compareSkeleton(backend, blob());
  check("ticking the blocker frees the waiter and removes the link", c2.ok && trow(harbour).state === "open" && !table.links.some((l) => l.taskId === harbour), JSON.stringify([trow(harbour), table.links]));

  // Delete a task: its row goes. Remove the island: its tasks lose the island.
  await act(async () => api.removeQuest(quests().findIndex((x) => x.id === harbour)));
  await K.mirrorSkeleton(backend, blob());
  check("a deleted task's row goes", !trow(harbour));
  const stay = quests().find((x) => !x.done && /^Ditchwater: /.test(x.t));
  await act(async () => api.removeIsland("Ditchwater"));
  await K.mirrorSkeleton(backend, blob());
  c2 = await K.compareSkeleton(backend, blob());
  check("after removing an island the tables still match the save", c2.ok, c2.diffs.slice(0, 4).join(" / "));
  if (stay && trow(stay.id)) check("…and a task that named it keeps its row, with no island", trow(stay.id).islandId === null, JSON.stringify(trow(stay.id)));

  // A copied save: same tasks, new ids — and (stage 2b) its links and keys
  // point at the COPY's tasks and islands, not the original's.
  await act(async () => api.addQuest("Crown Falls: buy sails"));
  await act(async () => api.addQuest("Crown Falls: rig the clipper"));
  await act(async () => api.addQuestBlocker(quests().findIndex((x) => x.t === "Crown Falls: rig the clipper"), "Crown Falls: buy sails"));
  const keyedWas = quests().filter((x) => x.k).map((x) => [x.t, x.k]);
  const cfWas = idOf("Crown Falls");
  const mine = new Set(quests().map((x) => x.id));
  await act(async () => api.duplicateSave("Third run"));
  {
    const rig = quests().find((x) => x.t === "Crown Falls: rig the clipper");
    const sails = quests().find((x) => x.t === "Crown Falls: buy sails");
    check("a duplicated save's blocker link points at the copy's own task", rig?.w === true && rig.wb?.join() === sails?.id && !mine.has(sails.id) && !rig.wq, JSON.stringify(rig));
    const keyedNow = quests().filter((x) => x.k).map((x) => [x.t, x.k]);
    const cfNow2 = idOf("Crown Falls");
    const on = (list, id) => list.filter(([, k]) => k.includes(id)).map(([t, k]) => t + k.replace(id, "*")).join();
    check("…and its keyed tasks carry the copy's island ids", on(keyedWas, cfWas).length > 0 && cfNow2 !== cfWas &&
      on(keyedNow, cfNow2) === on(keyedWas, cfWas) &&
      keyedNow.every(([, k]) => /^(build|unlock|grow|leave)\|i[a-z0-9]{6,24}\|/.test(k) && !k.includes(cfWas)), JSON.stringify([keyedWas, keyedNow]));
  }
  check("a duplicated save's tasks get new ids", quests().length === mine.size && quests().every((x) => TID.test(x.id || "") && !mine.has(x.id)), JSON.stringify(quests().map((x) => x.id)));
}

// Islands the tables cannot take yet are named, never guessed at.
{
  const sk = K.skeletonOf({
    saves: {
      anno1800: {
        list: [{ id: "", name: "Main" }, { id: "s2", name: "Copy" }],
        cur: "",
        data: {
          "": { islands: ["A", "B"], islandSetups: { A: { id: "iabc1234" } } },
          s2: { islands: ["A"], islandSetups: { A: { id: "iabc1234" } } },
        },
      },
    },
  });
  check("an island with no id yet waits, and is named", sk.waiting.includes("Main: B"), sk.waiting.join());
  check("an id used twice is taken once — the second waits", sk.islands.length === 1 && sk.waiting.includes("Copy: A"), JSON.stringify(sk));
}
// A blob from before saves existed: the top level is 1800's, g117 is 117's.
{
  const sk = K.skeletonOf({ islands: ["Old"], islandSetups: { Old: { id: "iold12345" } }, g117: { islands: [] } });
  check("a blob from before saves existed yields one save per game", sk.saves.map((s) => s.id).join() === "anno1800:,anno117:" && sk.islands[0]?.saveId === "anno1800:", JSON.stringify(sk));
  check("nothing at all is an empty skeleton, not an error", K.skeletonOf(null).saves.length === 0);
}

// --- stage 2b: order keys, on their own ----------------------------------------
{
  const T = await import(path.join(out, "taskKey.js"));
  const ok = (qs) => qs.every((q, i) => /^[0-9a-z]{1,12}$/.test(q.p || "") && (i === 0 || qs[i - 1].p < q.p));
  let list = T.orderKeys(Array.from({ length: 40 }, (_, i) => ({ t: "t" + i, done: i >= 30, w: i >= 20 && i < 30 })));
  check("a list with no keys is numbered in one go, in order", ok(list) && list.every((q) => q.p.length === 4), list.map((q) => q.p).join(" "));
  check("…with room left where open meets waiting and waiting meets done", list[20].p > list[19].p.slice(0, 1) + "zzz" && list[30].p > list[29].p.slice(0, 1) + "zzz", [list[19].p, list[20].p, list[29].p, list[30].p].join(" "));
  check("a list already in order is handed back as it is", T.orderKeys(list) === list);
  // A long play session: add at the end of the open block, tick (to the very
  // end), free to the top, drag about — 3,000 edits, one at a time.
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  let worst = 0, total = 0, big = 0, n = 0, longest = 0;
  for (let step = 0; step < 3000; step++) {
    const was = list;
    const next = list.slice();
    const openEnd = () => { let i = next.findIndex((q) => q.w || q.done); return i < 0 ? next.length : i; };
    const kind = rnd(10);
    if (kind < 4) next.splice(openEnd(), 0, { t: "n" + step, done: false, id: "x" });
    else if (kind < 7 && openEnd() > 0) { const [q] = next.splice(rnd(openEnd()), 1); next.push({ ...q, done: true }); }
    else if (kind < 8) { const i = next.findIndex((q) => q.w); if (i >= 0) { const [q] = next.splice(i, 1); next.unshift({ ...q, w: false }); } }
    else if (kind < 9 && openEnd() > 1) { const [q] = next.splice(rnd(openEnd()), 1); next.splice(rnd(openEnd()), 0, q); }
    else if (openEnd() > 0) { const [q] = next.splice(rnd(openEnd()), 1); const d = next.findIndex((x) => x.done); next.splice(d < 0 ? next.length : d, 0, { ...q, w: true }); }
    list = T.orderKeys(next, was);
    if (!ok(list)) { worst = -1; break; }
    const had = new Map(was.map((q) => [q.t, q.p]));
    const changed = list.filter((q) => had.has(q.t) && had.get(q.t) !== q.p).length + list.filter((q) => !had.has(q.t)).length;
    if (changed > 1) big++;
    worst = Math.max(worst, changed); total += changed; n++;
    longest = Math.max(longest, ...list.map((q) => q.p.length));
  }
  check("3,000 edits later every key is still in order", worst >= 0);
  check("…an edit changes ONE key, bar the rare renumbering", big <= 30 && total / n < 3, `${big} edits changed more than one; ${(total / n).toFixed(2)} keys an edit; worst ${worst}; longest key ${longest}; ${list.length} tasks`);
  check("…and no key ever grows past twelve characters", longest <= 12, String(longest));
  check("the id stays the last field when a key is written", Object.keys(T.orderKeys([{ t: "a", done: false, id: "tabc1234" }])[0]).pop() === "id");
}

await act(async () => r.unmount());
let bad = 0;
for (const t of results) {
  console.log(`${t.ok ? "ok  " : "FAIL"} - ${t.name}${t.ok || !t.detail ? "" : `  << ${t.detail}`}`);
  if (!t.ok) bad++;
}
if (bad) {
  console.error(`\n${bad} check(s) failed`);
  process.exit(1);
}
console.log("\nSKELETON VERIFIED");
