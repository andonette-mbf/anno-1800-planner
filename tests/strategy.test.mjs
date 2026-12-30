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
const {distributionStrategy,strategyFleet}=await import("./build/lib/distributionStrategy.js");
const {surplusTrades}=await import("./build/lib/surplus.js");
const empty={legs:[],loose:[],issues:0,ideas:0};
const d={islands:["West","Hub","South","East"],islandLinks:[],ships:[],
  islandSetups:{Hub:{distribution:{enabled:true,extras:[]}}}};
const row=(name,net,used=0)=>({name,net,used,produced:net+used});
const ledgers={West:[row("Fish",12,2),row("Wood",8)],South:[row("Fish",-3,3)],Hub:[],East:[]};
const plan=(board=empty)=>distributionStrategy(d,ledgers,board,surplusTrades(d,ledgers,[]));
const original=JSON.stringify([d,ledgers]);
assert.deepEqual(plan().recommended,[{good:"Fish",from:"West",to:"South",tpm:3}]);
assert.deepEqual(plan().spareOnly,["Wood"]);
assert.deepEqual(plan().pooled.map(l=>l.tpm),[3,3]);
assert.equal(JSON.stringify([d,ledgers]),original);
ledgers.East=[row("Fish",-1,1)];
d.islandSetups.East={stocks:{Fish:{priority:1}}};
assert.equal(plan().plans[0].kind,"Circuit");
assert.deepEqual(plan().recommended.map(l=>l.to),["East","South"]);
ledgers.Hub=[row("Fish",-2,2)];
assert.equal(plan().plans[0].kind,"Hub");
assert.equal(plan().pooled[0].tpm,6);
d.islandSetups.West={keepLocal:["Fish"]};
assert(!plan().plans.length);
d.islandSetups.West={};
d.islandSetups.East.noPool=["Fish"];
assert.equal(plan().pooled[0].tpm,5);
const staged=strategyFleet(d,ledgers,empty,plan().pooled,"10","Schooner").reserves.find(r=>r.name==="Hub");
assert.deepEqual([staged.keep,staged.stage],[20,30]);
const noHub={...d,islandSetups:{}};
const imports={West:[{...row("Fish",5),imp:[{from:"Hub",tpm:5}]}],South:[row("Fish",-5,5)]};
assert.equal(distributionStrategy(noHub,imports,empty,surplusTrades(noHub,imports,[])).plans.length,0);
ledgers.Hub=[];
assert(!plan({legs:[{from:"Hub",to:"South",goods:[{good:"Fish"}]}]}).plans[0].bypass);
d.islandSetups.West.stocks={Fish:{stock:4,reserve:5,committed:0,sales:"none"}};
assert(!plan().plans.length);
d.islandSetups.West.stocks.Fish={stock:100,reserve:5,committed:3,sales:"trader",trader:4,lap:10};
const legs=[...plan().recommended,{from:"South",to:"West",good:"Bread",tpm:3}];
const fleet=(t)=>strategyFleet(d,ledgers,empty,legs,t,"Schooner");
assert.equal(fleet("").extra,undefined);
assert.equal(fleet("10:00").extra,1);
assert.equal(fleet("10").runs[0].loads[0].returnCargo[0].tons,30);
assert.equal(fleet("10").reserves.find(r=>r.name==="West").keep,27);
d.ships=[{name:"Swift",type:"Schooner"}];
assert.equal(fleet("10").extra,0);
assert.equal(fleet("10").idle,1);
const source=process.argv.includes("--stdin") ? JSON.parse(readFileSync(0,"utf8")) : {
  islands:["West","Hub","South"],islandRegions:{West:"ow",Hub:"ow",South:"ow"},
  islandSetups:{Hub:{distribution:{enabled:true,extras:[]}},South:{importOnly:["Fish"]}},
  islandChecks:{West:[{t:"Fishery",done:true,n:2}]},islandPop:{South:{farmers:150}}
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
async function pick(name, text) {
  await click(name);
  const el = [...document.querySelectorAll(".ddopt")].find(o => o.textContent.trim() === text);
  assert(el, text);
  await act(async () => el.dispatchEvent(new dom.window.MouseEvent("click",{ bubbles:true })));
}
async function input(name, n) {
  const el = label(name);
  assert(el,name);
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,"value").set.call(el,String(n));
    el.dispatchEvent(new dom.window.Event("input", { bubbles:true }));
  });
}
dom.window.requestAnimationFrame = global.requestAnimationFrame = cb=>setTimeout(cb,0);
await render("distribution");
const before=JSON.stringify(api.data);
const summary=[...document.querySelectorAll("summary")].find(el=>el.textContent.startsWith("Distribution strategy"));
assert(summary);
const panel=summary.parentElement;
assert(!panel.open);
await act(async()=>{panel.open=true;panel.dispatchEvent(new dom.window.Event("toggle"));});
assert.match(panel.textContent,/Fish · Direct/);
assert.match(panel.textContent,/Leave at source|Still short/);
assert(!panel.textContent.includes("extra ships."));
await input("Strategy round trip","10:00");
assert.match(panel.textContent,/extra ship/);
if (process.argv.includes("--stdin")) {
  assert(panel.textContent.includes("Pennytown → Cape Jefferson · 0.45 t/min"));
  assert(panel.textContent.includes("Canned Food · Feeder"));
  assert(panel.textContent.includes("Grain · Feeder"));
  await pick("Strategy routes","Via Queen Anne");
  assert(panel.textContent.includes("Return after unloading"));
}
console.log(panel.textContent.slice(0,1150));
assert.equal(JSON.stringify(api.data),before);
if (!process.argv.includes("--stdin")) {
  await act(async()=>api.addIslandLink("Fish","West","Hub"));
  await act(async()=>api.setIslandPop("South","farmers",4000));
  const forecast = [...document.querySelectorAll("summary")].find(el=>el.textContent.startsWith("Production for other islands"));
  assert(forecast);
  const details = forecast.parentElement;
  const unchanged = JSON.stringify(api.data);
  await act(async()=>{details.open=true;details.dispatchEvent(new dom.window.Event("toggle"));});
  assert.match(details.textContent,/Increase output on West/);
  assert.match(details.textContent,/West → Hub → South/);
  await input("Production round trip","10");
  assert.match(details.textContent,/extra ships? needed/);
  assert.equal(JSON.stringify(api.data),unchanged);
}
await act(async()=>r.unmount());
console.log("Demand caps, direct, feeder, circuit, reserve, return loads and read-only UI verified");
