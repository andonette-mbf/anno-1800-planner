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
  `npx tsc src/lib/store.tsx src/lib/skeleton.ts --outDir tests/build --rootDir src/lib --module commonjs ` +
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
          },
        ])
      ),
    },
  },
});
const table = { saves: [], islands: [], writes: 0 };
const backend = {
  async read() {
    return JSON.parse(JSON.stringify({ saves: table.saves, islands: table.islands }));
  },
  async replace(sk) {
    table.saves = JSON.parse(JSON.stringify(sk.saves));
    table.islands = JSON.parse(JSON.stringify(sk.islands));
    table.writes++;
  },
};

let c = await K.compareSkeleton(backend, blob());
check("before anything is copied the check says what is missing", !c.ok && c.diffs.length === 8, JSON.stringify(c));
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
