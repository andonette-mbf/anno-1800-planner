// Sync safety + save history (build 196). Renders the real AppProviders in
// jsdom against a fake server that runs the REAL server rules
// (src/lib/stateHistory.ts) over an in-memory table — so both halves of the
// conversation are the shipped code. Each case is one way a save used to be
// (or could be) lost.
import { execSync } from "node:child_process";
import { JSDOM } from "jsdom";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const out = path.join(here, "build");

execSync(
  `npx tsc src/lib/store.tsx src/lib/stateHistory.ts --outDir tests/build --rootDir src/lib --module commonjs ` +
    `--target es2020 --resolveJsonModule --esModuleInterop --skipLibCheck --jsx react-jsx`,
  { cwd: root, stdio: "inherit" }
);

const dom = new JSDOM("<!doctype html><div id=root></div>", {
  url: "https://x.test/",
  pretendToBeVisual: true,
});
global.IS_REACT_ACT_ENVIRONMENT = true;
global.window = dom.window;
global.document = dom.window.document;
Object.defineProperty(global, "navigator", { value: dom.window.navigator, configurable: true });
global.localStorage = dom.window.localStorage;

const H = await import(path.join(out, "stateHistory.js"));

// ---- the server: an in-memory table behind the real rules -----------------
const clone = (x) => JSON.parse(JSON.stringify(x));
const srv = { row: null, versions: [], nextId: 1, clock: Date.now(), now: Date.now() };
const backend = {
  async row() { return srv.row && { data: clone(srv.row.data), updatedAt: srv.row.updatedAt }; },
  async write(data, expected = srv.row?.updatedAt ?? null, version) {
    if ((srv.row?.updatedAt ?? null) !== expected) return null;
    srv.clock = Math.max(srv.clock + 1, Date.now());
    srv.row = { data: clone(data), updatedAt: srv.clock };
    if (version) await H.keep(backend, version);
    return srv.clock;
  },
  async latest(kind) {
    const v = srv.versions.filter((x) => x.kind === kind).pop();
    return v ? v.createdAt : null;
  },
  async add(v) { srv.versions.push({ ...v, data: clone(v.data), id: srv.nextId++, createdAt: srv.now }); },
  async prune(kind, keep) {
    const ids = srv.versions.filter((x) => x.kind === kind).map((x) => x.id);
    const drop = new Set(ids.slice(0, Math.max(0, ids.length - keep)));
    srv.versions = srv.versions.filter((x) => !drop.has(x.id));
  },
  async list() { return srv.versions.slice().reverse().map(({ id, kind, note, at }) => ({ id, kind, note, at })); },
  async get(id) { return srv.versions.find((x) => x.id === id) || null; },
};
const reply = (r) => ({ ok: r.status < 300, status: r.status, json: async () => r.json });
let asideFails = false;
dom.window.fetch = async (url, init = {}) => {
  const body = init.body ? JSON.parse(init.body) : {};
  const m = init.method || "GET";
  if (url === "/api/auth") return reply({ status: 200, json: { auth: true, db: true, authed: true } });
  if (url === "/api/state" && m === "GET")
    return reply({ status: 200, json: srv.row ? clone(srv.row) : { data: null, updatedAt: 0 } });
  if (url === "/api/state" && m === "PUT") return reply(await H.putState(backend, body, srv.now));
  if (url === "/api/state/history" && m === "GET")
    return reply({ status: 200, json: { versions: await backend.list() } });
  if (url === "/api/state/history" && m === "POST") {
    if (typeof body.restore === "number") return reply(await H.restoreVersion(backend, body.restore, body.base));
    if (asideFails) return reply({ status: 500, json: {} });
    return reply(await H.setAside(backend, body.data, srv.now));
  }
  throw new Error("unexpected " + m + " " + url);
};
global.fetch = dom.window.fetch;

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const S = await import(path.join(out, "store.js"));

let api = null;
function Probe() {
  api = S.useCompanion();
  return null;
}
const wait = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const PUSH = 1500; // the store debounces a save by 1.2s
let rootEl = null;
async function mount() {
  rootEl = createRoot(document.getElementById("root"));
  await act(async () => {
    rootEl.render(React.createElement(S.AppProviders, null, React.createElement(Probe)));
  });
  await wait(50);
}
async function unmount() {
  await act(async () => rootEl.unmount());
}
// Another device saving: the server copy changes behind this one's back.
async function elsewhere(fn) {
  const d = clone(srv.row.data);
  fn(d.saves.anno1800.data[d.saves.anno1800.cur]);
  await backend.write(d);
}
const srvIslands = () => {
  const s = srv.row.data.saves.anno1800;
  return s.data[s.cur].islands.join(",");
};
const kinds = () => srv.versions.map((v) => v.kind).join(",");

const results = [];
const check = (name, cond, detail = "") => results.push({ name, ok: !!cond, detail });

// --- 1. an ordinary edit reaches the server -------------------------------
await mount();
await act(async () => api.addIsland("Crown Falls"));
await wait(PUSH);
check("an edit is saved to the server", srvIslands() === "Crown Falls", srvIslands());
check("…and is no longer marked unsaved", localStorage.getItem("anno_dirty") === "");

// --- 2. the copy before a sitting's first change is kept, once -------------
srv.now += H.SNAP_EVERY_MS + 1;
await act(async () => api.addIsland("Ditchwater"));
check("queued edits do not claim to be synced during debounce", api.sync === "syncing");
await wait(PUSH);
await act(async () => api.addIsland("Ile Royale"));
await wait(PUSH);
const autos = srv.versions.filter((v) => v.kind === "auto");
const lastAuto = autos[autos.length - 1];
check(
  "the copy from before this sitting is kept",
  lastAuto && lastAuto.data.saves.anno1800.data[""].islands.join(",") === "Crown Falls",
  JSON.stringify(lastAuto?.note)
);
check("…described in words", /1800: 1 island, \d+ open task/.test(lastAuto?.note || ""), lastAuto?.note);
const autoCount = autos.length;
await act(async () => api.addIsland("Extra"));
await wait(PUSH);
check(
  "more edits inside ten minutes keep no further copy",
  srv.versions.filter((v) => v.kind === "auto").length === autoCount
);

// --- 3. two devices: the other one saved first -----------------------------
await elsewhere((d) => d.islands.push("From The Laptop"));
await act(async () => api.addIsland("Typed Here"));
await wait(PUSH + 200);
check(
  "a save based on an older copy does not replace the newer one",
  srvIslands().includes("From The Laptop") && !srvIslands().includes("Typed Here"),
  srvIslands()
);
check("this device now shows the newer copy", api.data.islands.includes("From The Laptop"), api.data.islands.join(","));
const aside = srv.versions.filter((v) => v.kind === "aside").pop();
check(
  "…and what was typed here is set aside, not lost",
  aside && aside.data.saves.anno1800.data[""].islands.includes("Typed Here"),
  kinds()
);

// --- 4. coming back to the tab picks up another device's save --------------
// (Let the app's own follow-up save land first — a look is skipped while a
// save is on its way, because the server checks that one itself.)
await wait(PUSH);
await elsewhere((d) => d.islands.push("While Away"));
await act(async () => document.dispatchEvent(new dom.window.Event("visibilitychange")));
await wait(100);
check("returning to the tab fetches the newer copy", api.data.islands.includes("While Away"), api.data.islands.join(","));

// --- 5. restore ------------------------------------------------------------
const list = await api.listVersions();
check("the history lists the kept copies, newest first", list && list.length === srv.versions.length && list[0].id > list[list.length - 1].id);
const target = lastAuto.id;
let ok = false;
await act(async () => { ok = await api.restoreVersion(target); });
check("restore puts the old copy back on the server", ok && srvIslands() === "Crown Falls", srvIslands());
check("…and on screen", api.data.islands.join(",") === "Crown Falls", api.data.islands.join(","));
const kept = srv.versions.filter((v) => v.kind === "restore").pop();
check(
  "…keeping what it replaced, so the restore can be undone",
  kept && kept.data.saves.anno1800.data[""].islands.includes("While Away"),
  kinds()
);
await act(async () => api.addIsland("After Restore"));
await wait(PUSH);
check("edits after a restore save normally", srvIslands() === "Crown Falls,After Restore", srvIslands());
await unmount();

// --- 6. THE bug: an out-of-date device that only corrected itself on load --
// Old data, nothing typed. An island with no residents is written its first
// milestone on load (build 157) — an edit the app makes by itself. Before
// build 196 that marked the copy "unsaved", and unsaved local always won.
const serverBefore = JSON.stringify(srv.row);
localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Stale Isle"]));
localStorage.setItem("anno_sync_ts", "5");
const asides = srv.versions.filter((v) => v.kind === "aside").length;
await mount();
await wait(PUSH + 200);
check("an out-of-date device does not overwrite the server on load", JSON.stringify(srv.row) === serverBefore, srvIslands());
check("…it takes the server's copy", api.data.islands.join(",") === "Crown Falls,After Restore", api.data.islands.join(","));
check(
  "…and its own automatic correction is not treated as your work",
  srv.versions.filter((v) => v.kind === "aside").length === asides
);
await unmount();

// --- 7. an out-of-date device with REAL unsaved edits -----------------------
localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Offline Work"]));
localStorage.setItem("anno_sync_ts", "5");
localStorage.setItem("anno_dirty", "1");
await mount();
await wait(PUSH + 200);
check("unsaved edits on an out-of-date device do not overwrite the server", JSON.stringify(srv.row) === serverBefore);
const a2 = srv.versions.filter((v) => v.kind === "aside");
check(
  "…they are set aside in the history",
  a2.length === asides + 1 && a2[a2.length - 1].data.saves.anno1800.data[""].islands.includes("Offline Work"),
  kinds()
);
await unmount();

// --- 8. if they cannot be set aside, nothing is discarded -------------------
localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Precious"]));
localStorage.setItem("anno_island_setups", JSON.stringify({ Precious: { growth: { told: true } } }));
localStorage.setItem("anno_sync_ts", "5");
localStorage.setItem("anno_dirty", "1");
asideFails = true;
await mount();
await wait(PUSH + 200);
check("when the history is unavailable the server is left alone", JSON.stringify(srv.row) === serverBefore);
check("…and so is this device's copy", api.data.islands.join(",") === "Precious" && localStorage.getItem("anno_dirty") === "1", api.data.islands.join(","));
check("…with sync showing a problem", api.sync === "error", api.sync);
asideFails = false;
await unmount();

// A database restored to an earlier timestamp must not cause a retry loop.
const futureCopy = JSON.parse(localStorage.getItem("anno_planner_checkpoint"));
if (futureCopy) localStorage.setItem("anno_planner_checkpoint", JSON.stringify({...futureCopy,updatedAt:srv.row.updatedAt+100000}));
localStorage.setItem("anno_sync_ts", String(srv.row.updatedAt + 100000));
await mount();
await wait(PUSH + 200);
check("a rejected future base reconciles to the live save",
  api.sync === "synced" && Number(localStorage.getItem("anno_sync_ts")) === srv.row.updatedAt &&
  JSON.stringify(srv.row) === serverBefore && !api.data.islands.includes("Precious"));
check("the future device's edits are recoverable", srv.versions.at(-1)?.kind === "aside" &&
  srv.versions.at(-1).data.saves.anno1800.data[""].islands.includes("Precious"));
await unmount();

// --- 9. the rules themselves ------------------------------------------------
const old = await H.putState(backend, { data: { islands: ["x"] } }, srv.now);
check("a client from before build 196 (no base) can still save", old.status === 200);
const stale = await H.putState(backend, { data: { islands: ["y"] }, base: 5 }, srv.now);
check("a stale base is refused", stale.status === 409 && stale.json.updatedAt === srv.row.updatedAt);
check("a bad body is refused", (await H.putState(backend, { data: "no" })).status === 400);
check("restoring an unknown copy changes nothing", (await H.restoreVersion(backend, 99999)).status === 404);
for (let i = 0; i < H.KEEP.aside + 5; i++) await H.setAside(backend, { islands: ["a" + i] }, srv.now);
check("old copies are pruned", srv.versions.filter((v) => v.kind === "aside").length === H.KEEP.aside);
check("summary of a bare save", H.summarize({ islands: ["a", "b"], quests: [{ done: false }, { done: true }] }) === "2 islands, 1 open task", H.summarize({ islands: ["a", "b"], quests: [{ done: false }, { done: true }] }));
check("summary of nothing", H.summarize({}) === "empty");

// Both calls read the same row before either reaches the conditional write.
for (const initial of [true, false]) {
  if (initial) srv.row = null;
  const base = srv.row?.updatedAt ?? 0;
  srv.now += H.SNAP_EVERY_MS + 1;
  const before = srv.versions.length;
  const results = await Promise.all(["A", "B"].map(device =>
    H.putState(backend, { base, data: { device } }, srv.now)));
  const winner = results.findIndex(r => r.status === 200);
  const loser = results.find(r => r.status === 409);
  const label = initial ? "first insert" : "existing save";
  check(label + " has one winner and one conflict", winner >= 0 && !!loser);
  check(label + " keeps the winner and reports its version",
    srv.row.data.device === ["A", "B"][winner] && loser?.json.updatedAt === srv.row.updatedAt);
  check(label + " records no duplicate history", srv.versions.length === before + (initial ? 0 : 1));
}
const future = await H.putState(backend, { base: srv.row.updatedAt + 1, data: {} });
check("a future version cannot overwrite the current save", future.status === 409);

// M14 2c. Start with a clean save, then let another device get its edit
// in first. The losing device must rebase its edit and upload both.
srv.row = null;
srv.versions = [];
localStorage.clear();
await mount();
await act(async () => { api.addQuest("Lighthouse"); api.addQuest("Bakery"); });
await wait(PUSH);
const tasks = () => srv.row.data.saves.anno1800.data[""].quests;
const names = qs => qs.map(q => q.t).join(",");
const snapshot = clone(srv.row.data.saves);
await elsewhere(d => { d.quests[0].t = "Harbour"; });
await act(async () => api.renameQuest(1, "Bread"));
await wait(PUSH);
check("409 merges edits to different tasks on screen", names(api.data.quests) === "Harbour,Bread", names(api.data.quests));
check("merged edits stay dirty before retry", localStorage.getItem("anno_dirty") === "1");
await elsewhere(d => { d.quests[0].t = "Port"; });
await wait(PUSH * 2);
check("a third write during retry also survives", names(tasks()) === "Port,Bread", names(tasks()));
check("legacy mirror follows merged tasks", names(srv.row.data.quests) === "Port,Bread");
check("successful merge is synced without an aside", api.sync === "synced" &&
  localStorage.getItem("anno_dirty") === "" && !kinds().includes("aside"), kinds());
await unmount();

// Offline edit, including an actual reload before reconnecting.
localStorage.setItem("anno_quests", JSON.stringify([{ t: "Legacy page" }]));
// Edit through the same offline provider as a real disconnected browser.
// The old field keys are compatibility mirrors, not the authoritative copy.
const onlineFetch = global.fetch;
global.fetch = async () => reply({status:200,json:{auth:false, db:false}});
await mount();
await act(async () => api.renameQuest(0, "Pier"));
await unmount();
global.fetch = onlineFetch;
await elsewhere(d => { d.quests[1].done = true; });
await mount();
await wait(PUSH);
check("the standalone tracker no longer shares synced task storage",
  JSON.parse(localStorage.getItem("anno_quests"))[0].t === "Legacy page");
check("reload merges offline rename and remote completion", names(tasks()) === "Pier,Bread" &&
  tasks()[1].done && api.data.quests[1].done && !kinds().includes("aside"), names(tasks()));
await elsewhere(d => { d.quests[0].t = "Keep this"; });
await act(async () => api.renameQuest(0, "Also keep this"));
await wait(PUSH);
check("conflicting renames keep the server and set local work aside", tasks()[0].t === "Keep this" &&
  api.data.quests[0].t === "Keep this" && srv.versions.at(-1)?.kind === "aside" &&
  srv.versions.at(-1).data.quests[0].t === "Also keep this");
await unmount();

// A device adds a wait while a second device completes its blocker.
await mount();
await act(async () => api.addQuest("Sail"));
await wait(PUSH);
await elsewhere(d => { d.quests.find(q => q.t === "Keep this").done = true; });
await act(async () => api.addQuestBlocker(api.data.quests.findIndex(q => q.t === "Sail"), "Keep this"));
await wait(PUSH * 2);
check("a merged wait on a completed task is released", tasks()[0].t === "Sail" &&
  !tasks()[0].w && !tasks()[0].wb && tasks()[0].wr === "deps", names(tasks()));

// Make the first PUT take longer than a second edit's debounce. The second
// edit must use the first response's version even when changing the same id.
const normalFetch = global.fetch;
let releasePut;
const gate = new Promise(resolve => { releasePut = resolve; });
let sent = 0;
global.fetch = async (url, init) => {
  if (url === "/api/state" && init?.method === "PUT" && ++sent === 1) await gate;
  return normalFetch(url, init);
};
await act(async () => api.renameQuest(0, "First edit"));
await wait(PUSH);
await act(async () => api.renameQuest(0, "Second edit"));
await wait(PUSH);
check("successive edits queue behind a slow write", sent === 1);
await act(async () => releasePut());
await wait(100);
check("queued edit uses the acknowledged version", sent === 2 && tasks()[0].t === "Second edit" &&
  api.sync === "synced" && localStorage.getItem("anno_dirty") === "");
global.fetch = normalFetch;
await unmount();

// Two browser profiles start at the same version. Both edits go through the
// provider. Bring B back online first and check both profiles converge.
const profile = () => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]));
function switchProfile(data) {
  localStorage.clear();
  for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
}
const common = profile();
const asideCount = () => srv.versions.filter(v => v.kind === "aside").length;
const priorAsides = asideCount();
global.fetch = async (url, init) => url === "/api/auth"
  ? reply({ status: 200, json: { auth: false, db: false } }) : normalFetch(url, init);
await mount();
await act(async () => api.renameQuest(0, "From A"));
await unmount();
const deviceA = profile();
switchProfile(common);
await mount();
await act(async () => api.renameQuest(1, "From B"));
await unmount();
global.fetch = normalFetch;
await mount();
await wait(PUSH);
await unmount();
const deviceB = profile();
switchProfile(deviceA);
await mount();
await wait(PUSH);
const onA = names(api.data.quests);
check("two offline devices upload both task edits", onA.startsWith("From A,From B,") &&
  names(tasks()) === onA && api.sync === "synced", onA);
await unmount();
switchProfile(deviceB);
await mount();
check("both profiles converge without a History conflict", names(api.data.quests) === onA &&
  asideCount() === priorAsides && api.sync === "synced", names(api.data.quests));
await unmount();

const { mergeTasks, mergeTaskEdits } = await import(path.join(out, "taskMerge.js"));
const [a, b] = snapshot.anno1800.data[""].quests;
const renamed = { ...b, t: "new" };
check("delete and unrelated rename both survive", names(mergeTasks([a,b], [b], [a,renamed])) === "new");
check("delete versus edit conflicts", mergeTasks([b], [], [renamed]) === null);
check("identical edits agree", names(mergeTasks([b], [renamed], [renamed])) === "new");
check("missing or duplicate ids decline the merge",
  mergeTasks([a], [{ ...a, id: undefined }], [a]) === null && mergeTasks([a], [a,a], [a]) === null);
check("independent waits cannot create a cycle", mergeTasks([a,b],
  [{ ...a, w: true, wb: [b.id] },b], [a,{ ...b, w: true, wb: [a.id] }]) === null);
const insert = { ...a, id: "txyz12345", t: "same position" };
const both = mergeTasks([], [a], [insert]);
check("concurrent inserts get distinct deterministic positions",
  both.length === 2 && both[0].p < both[1].p && names(both) === names(mergeTasks([], [insert], [a])));
const mine = clone(snapshot), theirs = clone(snapshot);
mine.anno117.data[""].quests = [insert];
theirs.anno1800.data[""].quests = [renamed];
const across = mergeTaskEdits(snapshot, mine, theirs);
check("games merge independently", across.anno117.data[""].quests[0].id === insert.id &&
  names(across.anno1800.data[""].quests) === "new");
mine.anno1800.data[""].parkinglot = ["A"];
theirs.anno1800.data[""].parkinglot = ["B"];
check("competing non-task changes use History", mergeTaskEdits(snapshot, mine, theirs) === null);

// A failed initial GET leaves canSync false. Retry must still reconcile.
localStorage.clear();
global.fetch = async (url, init) => url === "/api/state" ? reply({ status: 503, json: {} }) : normalFetch(url, init);
await mount();
check("failed initial connection is visible", api.sync === "error");
global.fetch = normalFetch;
await act(async () => api.retrySync());
await wait(PUSH);
check("retry reconnects without a page reload", api.sync === "synced" && api.data.islands.join(",") === srvIslands());
await unmount();

// Two tabs share storage but have different React state. Test the interval
// before a storage event arrives, not just the eventual reload warning.
localStorage.clear();
srv.row = null;
const key = "anno_planner_checkpoint";
const town = "Tally Ho";
localStorage.setItem("anno_islands", JSON.stringify([town]));
localStorage.setItem("anno_island_regions",JSON.stringify({[town]:"ow"}));
localStorage.setItem("anno_island_pop",JSON.stringify({[town]:{workers:2800}}));
localStorage.setItem("anno_island_checks",JSON.stringify({[town]:[{t:"Bakery",done:true,n:4}]}));
localStorage.setItem("anno_island_setups",JSON.stringify({[town]:{houses:{workers:140}}}));
await mount();
await act(async()=>api.setIslandSetup(town,{houses:{workers:240}}));
await wait(PUSH);
const second=document.createElement("div");
document.body.appendChild(second);
let older;
function Other(){ older=S.useCompanion();return null; }
const secondRoot=createRoot(second);
await act(async()=>secondRoot.render(React.createElement(S.AppProviders,null,React.createElement(Other))));
await wait(80);
const bakeryIndex=api.data.quests.findIndex(q=>!q.done && q.t.endsWith("1× Bakery"));
const count=d=>d.islandChecks[town].find(c=>c.t==="Bakery").n;
check("four bakeries and a fifth requested", bakeryIndex>=0 && count(api.data)===4);
await act(async()=>api.toggleQuest(bakeryIndex,true,0));
check("unverified inventory changes leave the task open", count(api.data)===4 &&
  !api.data.quests[bakeryIndex].done && document.body.textContent.includes("left open"));
await act(async()=>api.toggleQuest(bakeryIndex,true));
const saved=localStorage.getItem(key);
const latest=JSON.parse(saved).saves.anno1800.data[""];
check("Bakery tick and new inventory are saved together", count(latest)===5 &&
  latest.quests.some(q=>q.t.endsWith("1× Bakery") && q.done));
await act(async()=>older.addIsland("Stale write"));
check("older tab stops before changing shared storage",localStorage.getItem(key)===saved &&
  !!second.querySelector('[role="alert"]') && second.textContent.includes("Reload planner"));
await wait(PUSH);
check("older tab cannot replace fifth Bakery on server",count(srv.row.data.saves.anno1800.data[""])===5 &&
  !srvIslands().includes("Stale write"));
await act(async()=>secondRoot.unmount());
const current=localStorage.getItem(key);
const proto=dom.window.Storage.prototype;
const real=proto.setItem;
proto.setItem=function(k,v){ if(k===key) throw new Error("quota"); return real.call(this,k,v); };
try {
  await act(async()=>api.addIsland("Not persisted"));
  check("failed checkpoint blocks the edit and warns",localStorage.getItem(key)===current &&
    !api.data.islands.includes("Not persisted") && document.body.textContent.includes("could not verify"));
} finally { proto.setItem=real; }
await unmount();
// A pre-upgrade tab can still write the old per-field keys.
localStorage.setItem("tracker_anno_island_checks","{}");
localStorage.setItem("anno_sync_ts","9999999999999");
localStorage.setItem("anno_dirty","1");
await mount();
check("reopening ignores superseded field keys",count(api.data)===5);
const wasVersion=srv.row.updatedAt;
const obsolete = await H.restoreVersion(backend,srv.versions[0].id,wasVersion-1);
check("stale history restore is refused",obsolete.status===409 && srv.row.updatedAt===wasVersion);
await unmount();

let fail = 0;
for (const r of results) {
  if (!r.ok) fail++;
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok || !r.detail ? "" : "  → " + r.detail}`);
}
console.log(`\n${results.length - fail}/${results.length} passed`);
process.exit(fail ? 1 : 0);
