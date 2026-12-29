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
const { settledLedgers } = await import("./build/lib/settlement.js");
const { supplyNeeds, compareSupply } = await import("./build/lib/supplyComparison.js");
const fixture = {
  islands:["Pennytown","St Matthew","Isla Del Islas"],
  islandRegions:{Pennytown:"ow","St Matthew":"nw","Isla Del Islas":"nw"},
  islandPop:{Pennytown:{farmers:1320,workers:1804,artisans:700},"St Matthew":{jornaleros:190,obreros:225}},
  islandItems:{"St Matthew":{fert:["Sugar Cane"]}},
  islandTrade:{Pennytown:["Rum"]},
  islandSetups:{Pennytown:{sleep:true},"St Matthew":{},"Isla Del Islas":{sleep:true}},
  islandChecks:{"St Matthew":["Sugar Cane Plantation","Lumberjack's Hut","Rum Distillery"].map(t=>({t,done:true}))},
};
const ledger = {Pennytown:[{name:"Rum",net:-1.4286,used:1.4286,produced:0,traded:true}],
  "St Matthew":[{name:"Rum",net:1.21427,used:.78573,produced:2},
    {name:"Wood",net:2,used:2,produced:4},{name:"Sugar Cane",net:0,used:2,produced:2}]};
const options = ()=>compareSupply(fixture,ledger,ledger,supplyNeeds(fixture,ledger)[0]);
const initial = JSON.stringify([fixture,ledger]);
const [local,supplier] = options();
assert.equal(options().length,2);
assert(local.blocked);
assert(Math.abs(supplier.missing-.21433)<1e-8);
assert.deepEqual(supplier.steps.map(s=>s.building),["Sugar Cane Plantation","Rum Distillery"]);
assert.equal(supplier.jobs[0].count,40);
assert.equal(JSON.stringify([fixture,ledger]),initial);
const setup = fixture.islandSetups["St Matthew"];
setup.stocks = {Rum:{sales:"harbour",harbour:0.1,stock:30,reserve:10,committed:5}};
setup.purpose = {output:{good:"Rum",tpm:0.4}};
assert(Math.abs(options()[1].spare-.71427)<1e-8);
assert.equal(options()[1].held.available,15);
setup.stocks.Rum.stock=3;
assert.equal(options()[1].spare,0);
delete setup.stocks.Rum.harbour;
assert(options()[1].unknown);
setup.stocks.Rum.policy="local";
assert.equal(options().length,1);
delete setup.stocks;
delete setup.purpose;
fixture.islandTrade["St Matthew"]=["Sugar Cane"];
assert(options()[1].steps.some(s=>s.good==="Sugar Cane" && s.importTpm>0));
delete fixture.islandTrade["St Matthew"];
const sourceRow = ledger["St Matthew"][0];
sourceRow.imp = [{from:"Isla Del Islas",tpm:1}];
assert(Math.abs(options()[1].spare-.21427)<1e-8,"Arrivals must not be counted as local output");
delete sourceRow.imp;
fixture.islandItems["St Matthew"].fert=[];
assert.deepEqual(options()[1].missingCrops,["Sugar Cane"]);
fixture.islandItems["St Matthew"].fert=["Sugar Cane"];
const fish = {Pennytown:[{name:"Fish",net:-.45,produced:0,used:.45,traded:true}]};
const atHome = compareSupply(fixture,fish,fish,supplyNeeds(fixture,fish)[0])[0];
assert.equal(atHome.steps[0].building,"Fishery");
assert.equal(atHome.jobs[0].count,25);
assert.equal(fish.Pennytown[0].traded,true);
const source = process.argv.includes("--stdin") ? JSON.parse(readFileSync(0,"utf8")) : fixture;
function seed(snapshot) { for (const [key, value] of Object.entries(snapshot))
  localStorage.setItem("anno_" + key.replace(/[A-Z]/g, s => "_" + s.toLowerCase()), JSON.stringify(value));
}
seed(source);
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
dom.window.requestAnimationFrame = global.requestAnimationFrame = cb=>setTimeout(cb,0);
await render();
const original = JSON.stringify(api.data);
const ledgers = settledLedgers(api.data,"anno1800");
const summary = [...document.querySelectorAll("summary")].find(e=>e.textContent.startsWith("Compare supply options"));
assert(summary);
const panel = summary.parentElement;
await act(async()=>{panel.open=true;panel.dispatchEvent(new dom.window.Event("toggle"));});
const rum = supplyNeeds(api.data,ledgers).find(n=>n.island==="Pennytown" && n.good==="Rum");
assert(rum);
if (!label("Compare supplies for").textContent.includes("Rum for Pennytown")) {
  await click("Compare supplies for");
  const e=[...document.querySelectorAll(".ddopt")].find(e=>e.textContent.includes("Rum for Pennytown"));
  await act(async()=>e.click());
}
assert.match(panel.textContent,/Madame Kahina/);
const compare = compareSupply(api.data,ledgers,settledLedgers(api.data,"anno1800",true),rum);
console.log("Rum demand",rum.rate,"options",compare.map(o=>[o.name,o.spare,o.steps.map(s=>s.building),o.jobs]));
for (const n of ["Trader","St Matthew"]) {
  const input = label(n+" round trip");
  assert(input,n);
  await act(async()=>{
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,"value").set.call(input,"10:00");
    input.dispatchEvent(new dom.window.Event("input",{bubbles:true}));
  });
  assert(input.parentElement.parentElement.textContent.includes(Math.ceil(10*rum.rate)+" t per trip"));
}
assert.equal(JSON.stringify(api.data),original);
await act(async()=>r.unmount());
console.log("Verified local production, trade, commitments, trip loads and unchanged save");
