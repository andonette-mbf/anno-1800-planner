// Build 164: the 👥 Residents card on the Tasks page says when residents'
// goods are short or only just covered, counts houses, and carries the
// lifestyle switch. Rendered for real in jsdom, on the save that started it:
// Freddiesburg, 942 Farmers + 766 Workers, 3 Fisheries, 3 Schnapps Distilleries.
//   Fish     makes 6.0, eats 1708 × 0.0025    = 4.27   → +1.73 (40% spare)
//   Schnapps makes 6.0, eats 1708 × 0.0033333 = 5.6933 → +0.31 ( 5% spare)
import { execSync } from "node:child_process";
import { JSDOM } from "jsdom";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const out = path.join(here, "build");
execSync("npx tsc -p tests/tsconfig.quests.json", { cwd: root, stdio: "inherit" });
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  return resolve.call(this, req.startsWith("@/") ? path.join(out, req.slice(2)) : req, ...rest);
};

const dom = new JSDOM("<!doctype html><div id=root></div>", { url: "https://x.test/" });
global.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.Element.prototype.scrollIntoView = function () {};
(await import("./radix-env.mjs")).radixEnv(dom);
global.window = dom.window;
global.document = dom.window.document;
Object.defineProperty(global, "navigator", { value: dom.window.navigator, configurable: true });
global.localStorage = dom.window.localStorage;
dom.window.fetch = () => Promise.reject(new Error("no server"));
global.fetch = dom.window.fetch;

const ISLE = "Freddiesburg";
localStorage.setItem("anno_islands", JSON.stringify([ISLE]));
localStorage.setItem("anno_island_checks", JSON.stringify({
  [ISLE]: [{ t: "Fishery", n: 3, done: true }, { t: "Schnapps Distillery", n: 3, done: true }],
}));
localStorage.setItem("anno_island_pop", JSON.stringify({ [ISLE]: { farmers: 942, workers: 766 } }));

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const S = await import(path.join(out, "lib/store.js"));
const E = await import(path.join(out, "lib/engine.js"));
const TV = await import(path.join(out, "components/TrackerView.js"));
const TrackerView = TV.TrackerView ?? TV.default?.TrackerView;

const r = createRoot(document.getElementById("root"));
await act(async () => {
  r.render(React.createElement(S.AppProviders, null,
    React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "tasks" })));
});

const results = [];
const check = (name, cond, detail = "") => results.push({ name, ok: !!cond, detail });
const text = (sel) => [...document.querySelectorAll(sel)].map((el) => el.textContent).join(" | ");
const click = (el) => act(async () => {
  el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
});
const nativeValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
const type = async (el, v) => {
  nativeValue.call(el, v);
  await act(async () => el.dispatchEvent(new dom.window.Event("input", { bubbles: true })));
};
const box = (label) => document.querySelector(`#taskpop input[aria-label="${label}"]`);

// --- thin: covered, but under a tenth to spare ----------------------------
check("Schnapps is flagged thin at 5% spare", /Schnapps \+0\.31 \(5% spare\)/.test(text(".taskpopthin")), text(".taskpopthin"));
check("Fish, at 40% spare, is not", !/Fish/.test(text(".taskpopthin")));
// 942 Farmers wear Work Clothes and nobody makes any.
check("what is actually short is named too", /Work Clothes/.test(text(".taskpopshort")), text(".taskpopshort"));

// --- the lifestyle switch, where the residents are typed -------------------
const life = () => document.querySelector(`#taskpop [aria-label="Count lifestyle needs on ${ISLE}"]`);
check("lifestyle needs start off", life()?.getAttribute("aria-pressed") === "false");
check("…so no lifestyle good is asked for", !/Flour/.test(text(".taskpopshort")));
await click(life());
check("pressing it counts them", life()?.getAttribute("aria-pressed") === "true");
check("…and Farmers' Flour goes short", /Flour/.test(text(".taskpopshort")), text(".taskpopshort"));
await click(life());
check("pressing again leaves them out", !/Flour/.test(text(".taskpopshort")));

// --- houses: a residence eats for its full capacity ------------------------
// 100 Farmer houses (1,000) + 75 Worker houses (1,500) = 2,500 × 0.0025 = 6.25
// Fish against 6.0 made: short by 0.25, which is one more Fishery.
check("a houses box per tier that has residents", box(`Farmers houses on ${ISLE}`) && box(`Workers houses on ${ISLE}`));
check("…and none for an empty tier", !box(`Artisans houses on ${ISLE}`));
await type(box(`Farmers houses on ${ISLE}`), "100");
await type(box(`Workers houses on ${ISLE}`), "75");
check("the card says who the houses eat for", /100 houses hold 1000 Farmers/.test(text(".taskpophouses")), text(".taskpophouses"));
check("Fish is now short by 0.25", /Fish -0\.25/.test(text(".taskpopshort")), text(".taskpopshort"));
check("…and the to-do list asks for a Fishery", /Freddiesburg: build 1× Fishery/.test(text("#questList")), text("#questList").slice(0, 300));
check("the count is saved with the island",
  JSON.stringify(JSON.parse(localStorage.getItem("anno_island_setups") || "{}")[ISLE]?.houses) ===
    JSON.stringify({ farmers: 100, workers: 75 }), localStorage.getItem("anno_island_setups"));
// Clearing the boxes goes back to the headcount — and withdraws the task.
await type(box(`Farmers houses on ${ISLE}`), "");
await type(box(`Workers houses on ${ISLE}`), "");
check("clearing the houses withdraws the Fishery task", !/build 1× Fishery/.test(text("#questList")));

// --- build 172: one switch hides every task the app wrote, deleting none ------
await type(box(`Farmers houses on ${ISLE}`), "100");
await type(box(`Workers houses on ${ISLE}`), "75");
const stored = () => JSON.parse(localStorage.getItem("anno_quests") || "[]").filter((q) => !q.done).length;
const sw = () => document.querySelector(".qauto");
const before = stored();
check("with the switch on, the Fishery task is listed", /build 1× Fishery/.test(text("#questList")) && /on$/.test(sw().textContent.trim()), sw()?.textContent);
await click(sw());
check("switched off, no automatic task is on screen", !/build \d+× /.test(text("#questList")), text("#questList").slice(0, 200));
check("…the tally says how many are hidden", /\d+ automatic hidden/.test(text(".qautohid")), text(".fleetsum"));
check("…and not one was deleted", stored() === before && before > 0, `${stored()} vs ${before}`);
check("the choice is remembered", localStorage.getItem("anno_auto_off") === "1", String(localStorage.getItem("anno_auto_off")));
check("the catch-up and clear buttons step aside too", !document.querySelector(".catchup") && !document.querySelector(".clearauto"));
await click(sw());
check("switched back on, they are all there again", /build 1× Fishery/.test(text("#questList")) && localStorage.getItem("anno_auto_off") === null);

await act(async () => r.unmount());
let bad = 0;
for (const x of results) {
  console.log(`${x.ok ? "ok  " : "FAIL"} - ${x.name}${x.ok || !x.detail ? "" : "  << " + x.detail}`);
  if (!x.ok) bad++;
}
if (bad) { console.error(`\n${bad} check(s) failed`); process.exit(1); }
console.log("\nRESIDENTS CARD VERIFIED");
