// Run with node tests/calculator-ui.test.mjs. Exercise the same panels and
// generation counter as AppShell without depending on a database.
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { radixEnv,suggestTools } from "./radix-env.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
execSync("npx tsc -p tests/tsconfig.calculator.json", { cwd: path.dirname(here), stdio: "inherit" });
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...args) {
  return resolve.call(this, req.startsWith("@/") ? path.join(here, "build", req.slice(2)) : req, ...args);
};
const dom = new JSDOM("<div id=root></div>", { url: "https://x.test/" });
const w = dom.window;
radixEnv(dom);
w.cancelAnimationFrame = clearTimeout;
w.matchMedia = () => ({ matches: false });
Object.assign(globalThis, { window: w, document: w.document, localStorage: w.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true, fetch: async () => { throw Error("offline"); } });
Object.defineProperty(globalThis, "navigator", { value: w.navigator, configurable: true });

const { createElement: h, act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AppProviders } = await import("./build/lib/store.js");
const { defaultStateFor, buildingRows, optimPlan, perfectRatio } = await import("./build/lib/engine.js");
const { encodeHash, decodeHash } = await import("./build/lib/hash.js");
const { LeftPanel } = await import("./build/components/calc/LeftPanel.js");
const { Results } = await import("./build/components/calc/Results.js");
const root = createRoot(document.getElementById("root"));
let state;
function Calculator({ initial }) {
  const [st, setState] = useState(initial);
  const [gen, bump] = useState(0);
  state = st;
  const props = { st, gen, patch: patch => setState(prev => ({ ...prev, ...patch })),
    bumpGen: () => bump(n => n + 1) };
  return h(AppProviders, null, h(LeftPanel, props), h(Results, props));
}
const mount = async (initial, key) => act(async () => root.render(h(Calculator, { initial, key })));
const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const fire = async (el, type = "click") => act(async () => {
  el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, button: 0 }));
});
const button = text => all("button").find(b => b.textContent.trim() === text || b.querySelector("strong")?.textContent === text);
const tab = name => fire(button(name), "mousedown");
const fill = async (el, value) => act(async () => {
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, "value").set.call(el, value);
  el.dispatchEvent(new w.Event("input", { bubbles: true }));
});

await mount({ ...defaultStateFor("anno1800"), tab: "whole" }, "start");
assert.equal(all(".calcExamples button").length, 5);
await fire($(".calcExamples button"));
assert.equal($("#summary .v").textContent.trim(), String(optimPlan(state).total));
assert.equal(all("#selected input").length, 2);
await tab("Buildings");
const total = $("#summary").textContent;
await fill($(".calcFilter input"), "iron mine");
assert.equal(all(".buildTable tbody tr:not(.grp)").length, 1);
assert.equal($("#summary").textContent, total);
await fire(button("Clear filters"));
assert.equal(all(".buildTable tbody tr:not(.grp)").length, buildingRows(state).rows.length);
await fill($("#selected input"), "1.5");
await fire(button("Surplus only"));
assert.equal(all(".buildTable tbody tr:not(.grp)").length, buildingRows(state).rows.filter(r => r.sur > 1e-6).length);
await tab("Perfect ratio");
assert.ok($(".planAdvice").textContent.includes(perfectRatio(state).total + " buildings"));
await tab("Shared resources");
assert.ok($(".shareCard"));
await tab("Chain tree");
assert.ok($(".tree ul ul"));
await tab("Optimal build");
await fire(button("Population"));
await fire(button("Small Old World city"));
assert.equal(Object.values(state.pop).reduce((a,b) => a + b), 5300);
await fire($("#elecTog button:last-child"));
await fire($("#siloTog button:last-child"));
await fire($("#roundTog button:last-child"));
const hash = encodeHash(state);
await mount(decodeHash(hash), "restored");
assert.equal(encodeHash(state), hash);
assert.ok(state.electricity && state.silo && !state.round);
assert.equal($('[aria-label="Farmers residents"]').value, "2500");
await fire(button("Final goods"));
assert.equal($("#selected input").value, "1.5");
await fire(button("Clear"));
assert.equal(all("#selected input").length, 0);
assert.equal(state.pop.farmers, 2500);

await mount({ ...defaultStateFor("anno1800"), tab: "whole",
  sel: { bricks: { mode: "fac", val: 1 } } }, "bricks");
assert.equal($(".optionalCount").textContent, "1 required + 1 optional");
assert.equal($("#summary .v").textContent.trim(), String(optimPlan(state).total));
await fill($("#selected input"), "0");
assert.match($(".calcStart").textContent, /above zero/);

// A 90s cannery uses 2/3 t/min. Each pepper farm produces 1/2 t/min.
// The sewing machine factory shares iron but doesn't consume peppers.
await mount({ ...defaultStateFor("anno1800"), tab: "whole", round: false, coalTime: 15,
  sel: { canned_food: { mode: "fac", val: 8 }, sewing_machines: { mode: "fac", val: 1 } } }, "cans");
const pepperCount = () => all("tbody tr").find(row => row.textContent.includes("Red Peppers"))
  .querySelector(".round").textContent.trim();
assert.equal(pepperCount(), "×11"); // ceil(8 × 4/3)
assert.deepEqual(perfectRatio(state).counts, [6, 2]);
const beforePreview = encodeHash(state);
await fire(button("Resource-led"));
const resource = () => $('[aria-label="Resource building"]');
const share = () => $('[aria-label="Share resource with"]');
assert.match(resource().textContent, /Iron Mine · 4 t\/min/);
assert.match($(".planAdvice").textContent, /3× Cannery2 t\/min Iron/);
assert.match($(".planAdvice").textContent, /1× Sewing Machine Factory2 t\/min Iron/);
assert.equal(pepperCount(), "×4");
assert.equal($("#summary .v").textContent.trim(), "20");
const pickResourceOption = async (trigger, name) => {
  await fire(trigger);
  const item = all(".ddopt").find(el => el.textContent.includes(name));
  assert.ok(item, name);
  await fire(item);
};
await pickResourceOption(share(), "Weapons · 0.67");
assert.match($(".planAdvice").textContent, /Weapon Factory/);
assert.equal(encodeHash(state), beforePreview);
await fire($('[aria-label="Remove Weapons"]'));
await pickResourceOption(resource(), "Red Pepper Farm");
assert.equal(pepperCount(), "×1");
assert.match($(".planAdvice").textContent, /75%/);
assert.match($(".planAdvice").textContent, /unchanged.*Sewing Machines/);
await fire(button("Meet targets"));
assert.equal(pepperCount(), "×11");
await fire(button("Resource-led"));
await fire(button("Use as targets"));
assert.equal($("#selected input").value, "3");
assert.equal(state.sel.sewing_machines.val, 1);
assert.equal(pepperCount(), "×4");
await fill(all("#selected input")[0], "6");
await fill(all("#selected input")[1], "2");
assert.equal(pepperCount(), "×8");
assert.equal(optimPlan(state).baseTotal, 38);
assert.equal(optimPlan(state).baseUtil, 1);
await fill(all("#selected input")[0], "3");
await fill(all("#selected input")[1], "1");
assert.equal(pepperCount(), "×4");
assert.equal(optimPlan(state).baseCounts.iron, 1); // 2 + 2 t/min fits one mine
await fill(all("#selected input")[0], "3.01");
assert.equal(pepperCount(), "×5"); // genuine excess still rounds up

// Discover a second production line starting from only canned food.
await mount({ ...defaultStateFor("anno1800"), tab: "whole",
  sel: { canned_food: { mode: "fac", val: 1 } } }, "sharing");
await fire(button("Resource-led"));
assert.equal(pepperCount(), "×8");
await pickResourceOption(share(), "Sewing Machines");
assert.equal(pepperCount(), "×4");
assert.equal(all("#selected input").length, 1);
await fire(button("Use as targets"));
assert.equal(all("#selected input").length, 2);
assert.equal(state.sel.canned_food.val, 3);
assert.equal(state.sel.sewing_machines.val, 1);

await mount(defaultStateFor("anno117"), "rome");
assert.equal(state.rome.packs, 0);
const specialist=$('[aria-label="Find a Rome specialist"]');
const menu=suggestTools(dom,act);
await menu.type(specialist,"Tiranna");
await fire(menu.rows(specialist)[0]);
assert.equal(state.rome.specialist,"160513");
await fire(button("Remove specialist"));
await fire(button("Dawn of the Delta"));
assert.ok(button("Aegyptus"));
await fire(button("Aegyptus"));
await fire(button("Dawn of the Delta"));
assert.equal(state.regionFilter, 1);
assert.ok(!button("Aegyptus"));
await fire(button("Houses"));
await fire(button("Medium · 125%"));
assert.equal(state.cons,125);
await fire(button("Albion"));
await fire(button("Albion town"));
assert.equal(state.regionFilter, 2);
assert.equal(state.pop.waders, 120);
assert.equal(state.pop.smiths, 80);
assert.ok($(".buildTable") && !$("#elecTog"));
await act(async () => root.unmount());
console.log("CALCULATOR UI VERIFIED");
