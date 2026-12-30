import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
Object.defineProperty(global, "navigator", {
  value: dom.window.navigator,
  configurable: true,
});
global.localStorage = dom.window.localStorage;
dom.window.fetch = () => Promise.reject(new Error("no server"));
global.fetch = dom.window.fetch;
const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const S = await import(path.join(out, "lib/store.js"));
const E = await import(path.join(out, "lib/engine.js"));
const TV = await import(path.join(out, "components/TrackerView.js"));
const TrackerView = TV.TrackerView ?? TV.default?.TrackerView;

const { allocateStock, surplusTrades, warning } = await import("./build/lib/surplus.js");
const { balance, protectedStock, parseStocks, saleRate } = await import("./build/lib/stock.js");
const { docklandsPlan } = await import("./build/lib/islandSetup.js");
const { routeInstructions } = await import("./build/lib/shipping.js");
const { empireAdvice } = await import("./build/lib/advisor.js");

const budget = { stock: 110, reserve: 20, committed: 10, sales: "both", harbour: 0.5, trader: 10, lap: 5 };
const row = { name: "Bricks", net: 5, used: 2, produced: 7 };
assert.equal(saleRate(budget), 2.5);
const b = balance(row.name, row, budget);
assert.equal(b.remaining, 2.5);
assert.equal(b.keep, 40);
assert.equal(b.available, 70);
assert.equal(protectedStock(budget, 30), 50);
assert.equal(balance("Bricks", row).available, undefined);
for (const k of ["reserve","stock","committed","sales","harbour","trader","lap"]) {
  const s = { ...budget, [k]: undefined };
  assert.equal(balance("Bricks", row, s).available, undefined);
}
assert.equal(balance("Bricks", row, { ...budget, stock: 0 }).available, 0);
assert.equal(balance("Bricks", row, { stock: 50, target: 50 }).room, 0);
assert.equal(balance("Bricks", row, { target: 0 }).room, 0);
assert.equal(balance("Bricks", row, { capacity: 0 }).room, 0);
assert.equal(balance("Soap", row).policy, "local");
assert.equal(balance("Work Clothes", row).policy, "sell");
assert.equal(balance("Sewing Machines", row).policy, "share");
assert.equal(balance("Timber", row).policy, "build");
assert.equal(parseStocks({ Bricks: { stock: -1, lap: 0, priority: -2, sales: "bogus" } }), undefined);
assert.deepEqual(parseStocks({ Bricks: budget }), { Bricks: budget });
assert.match(warning("Bricks", row, { ...budget, stock: 39 }), /below protected/i);
assert.match(warning("Bricks", row, { ...budget, lap: 1 }), /sales exceed/i);
assert.match(warning("Bricks", row, { ...budget, lap: undefined }), /full lap/i);

const setups = {
  Pennytown: { stocks: { Bricks: budget } },
  Crown: { capitalFor: "ow", stocks: { Bricks: { stock: 20, capacity: 100, target: 50 } } },
  Site: { responsibilities: ["construction"], stocks: { Bricks: { stock: 0, capacity: 60 } } },
  South: { capitalFor: "nw" },
};
const d = { islands: Object.keys(setups), islandSetups: setups, islandChecks: {}, islandPop: {}, islandItems: {},
  islandRegions: { Pennytown: "ow", Crown: "ct", Site: "ow", South: "nw" }, islandTrade: {}, islandLinks: [] };
const ledgers = { Pennytown: [row], Site: [], Crown: [], South: [] };
const before = JSON.stringify([d,ledgers]);
const offers = () => allocateStock(d,ledgers,"Bricks");
const deliveries = () => offers().map(o => [o.to,o.tons]);
assert.deepEqual(deliveries(), [["Crown",30],["Site",40]]);
assert.equal(offers()[0].free, 80);
assert.equal(offers()[0].room, 30);
assert.equal(JSON.stringify([d,ledgers]),before);
setups.Site.stocks.Bricks.priority = 1;
assert.deepEqual(deliveries(), [["Site",60],["Crown",10]]);
setups.Site.stocks.Bricks.stock = 60;
assert.deepEqual(deliveries(), [["Crown",30]]);
delete setups.Site.stocks.Bricks.stock;
assert.deepEqual(deliveries(), [["Site",undefined],["Crown",undefined]]);
setups.Site.stocks.Bricks.stock = 0;
d.islands.push("Mill");
setups.Mill = { stocks: { Bricks: { ...budget, stock: 90 } } };
d.islandRegions.Mill = "ow";
ledgers.Mill = [row];
assert.deepEqual(deliveries(), [["Site",60],["Crown",10],["Crown",20]]);
setups.Mill.stocks.Bricks.policy = "local";
assert.deepEqual(deliveries(), [["Site",60],["Crown",10]]);
const managed = { ...budget, policy: "share" };
setups.Pennytown.stocks.Bricks = managed;
ledgers.Crown = [{ ...row, produced: 0, used: 7, net: -7 }];
const match = () => surplusTrades(d,ledgers,[]);
assert.deepEqual(match(), [], "build local bricks first");
setups.Crown.importOnly=["Bricks"];
assert.deepEqual(match(), [{ from: "Pennytown", to: "Crown", good:"Bricks", tpm:2.5 }]);
assert.deepEqual(surplusTrades(d,ledgers,match()), []);
assert.equal(docklandsPlan([row], { stocks: { Bricks: { ...managed, stock: undefined } }, minutes: 10 }).exports.length, 0);
assert.equal(docklandsPlan([row], { ...setups.Pennytown, minutes: 10 }).exports[0].tons,25);
const run = {from:"Pennytown",to:"Crown",goods:[{good:"Bricks"}],loads:[]};
assert.equal(routeInstructions(run,[run],ledgers,50,15,setups).goods[0].source.keep,50);
managed.lap = 1;
assert.deepEqual(match(), []);
assert.deepEqual(offers(), []);
const board = { legs: [] };
const advice = empireAdvice(d,ledgers,board);
assert(advice.some(a => a.island === "Pennytown" && a.stockGood === "Bricks"));
setups.Pennytown.sleep = true;
assert(!empireAdvice(d,ledgers,board).some(a => a.island === "Pennytown"));
console.log("Stock, reserves, separate sales, priorities, shared capacity and safety checks verified");

// The replay receives a read-only snapshot on stdin. Even the UI exercise
// runs entirely against local jsdom storage with network calls disabled.
const source = process.argv.includes("--stdin") ? JSON.parse(readFileSync(0,"utf8")) : {
  islands: ["Pennytown", "St Matthew", "Isla Del Islas", "Taborime"],
  islandRegions: { Pennytown:"ow", "St Matthew":"nw", "Isla Del Islas":"nw", Taborime:"en" },
  islandSetups: { Pennytown: { id:"ipenny123", sleep:true, growth:{paused:true} } },
  islandChecks: { Pennytown: [{ t:"Brick Factory", done:true, n:4 }] },
  islandPop: { Pennytown: { farmers:1320, workers:1804, artisans:700 } },
};
for (const [key, value] of Object.entries(source))
  localStorage.setItem("anno_" + key.replace(/[A-Z]/g, s => "_" + s.toLowerCase()), JSON.stringify(value));
let api;
function Probe({ section }) {
  api = S.useCompanion();
  return React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section, go: () => {} });
}
let r = createRoot(document.getElementById("root"));
const render = (section = "overview") => act(async () => {
  r.render(React.createElement(S.AppProviders, null, React.createElement(Probe, { section })));
});
const label = name => document.querySelector('[aria-label="' + name + '"]');
async function click(name, parent = document) {
  const button = [...parent.querySelectorAll("button")].find(el =>
    el.getAttribute("aria-label") === name || el.textContent === name);
  assert(button && !button.disabled, "Missing control " + name);
  await act(async () => button.click());
}
await render();
const savedStock = (name) => api.data.islandSetups[name]?.stocks?.Bricks;
const snapshot = () => JSON.stringify([api.data.quests,api.data.islandChecks,api.data.islandPop,
  api.data.islandTrade,api.data.islandLinks,api.data.ships]);
const initial = snapshot();
const panel = [...document.querySelectorAll("details")].find(el => el.querySelector("summary")?.textContent.includes("Surplus management"));
assert(panel);
await act(async () => {
  panel.open = true;
  panel.dispatchEvent(new dom.window.Event("toggle"));
});
async function pick(name, text) {
  await click(name);
  const el = [...document.querySelectorAll(".ddopt")].find(o => o.textContent.trim() === text);
  assert(el, text);
  await act(async () => el.dispatchEvent(new dom.window.MouseEvent("click",{ bubbles:true })));
}
async function input(name, n, island = "Pennytown") {
  const el = label(name + " on " + island);
  assert(el,name);
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,"value").set.call(el,String(n));
    el.dispatchEvent(new dom.window.Event("input", { bubbles:true }));
  });
}
await pick("Manage surplus good","Bricks");
await click("Edit Bricks on Pennytown");
await input("In storage (t)",110);
await input("Minimum stock (t)",20);
await input("Builds and pickups (t)",10);
await pick("Sales on Pennytown","Harbour and trader");
await input("Harbour sales (t/min)",0.5);
await input("Trader load (t)",10);
assert.match(panel.textContent,/full lap/);
await input("Round trip (min)",5);
assert.match(panel.textContent,/Above reserve · 70 t/);
assert(!savedStock("Pennytown"));
await click("Save stock plan");
assert.equal(savedStock("Pennytown").stock,110);
assert(savedStock("Pennytown").observed > 0);
assert.equal(api.data.islandSetups.Pennytown.sleep,source.islandSetups.Pennytown.sleep);
assert.equal(snapshot(),initial);
const imported = S.parseSaveExport(S.makeSaveExport("anno1800","Copy",api.data));
assert.deepEqual(imported.data.islandSetups.Pennytown.stocks.Bricks, savedStock("Pennytown"));
await click("Edit Bricks on Pennytown");
await input("Storage capacity (t)",10);
assert([...panel.querySelectorAll("button")].find(b=>b.textContent==="Save stock plan").disabled);
await click("Cancel");
assert.equal(savedStock("Pennytown").capacity,undefined);
await act(async () => api.addIsland("Test Cape", [], "ct"));
await act(async () => api.setIslandSetup("Test Cape",{ responsibilities:["construction"] }));
assert.match(panel.textContent,/Check before loading/);
await click("Edit Bricks on Test Cape");
await input("Storage capacity (t)",100,"Test Cape");
await input("In storage (t)",20,"Test Cape");
await input("Preferred stock (t)",50,"Test Cape");
await click("Save stock plan");
assert.match(panel.textContent,/Pennytown → Test Cape · Up to 30 t/);
assert.equal(savedStock("Pennytown").stock,110);
await act(async () => r.unmount());
r = createRoot(document.getElementById("root"));
await render();
assert.equal(savedStock("Pennytown").trader,10);
assert.equal(savedStock("Test Cape").target,50);
await act(async () => r.unmount());
console.log("Stock editor, cancel, capacity, paused island, preview, backup and reload verified");
