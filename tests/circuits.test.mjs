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
const { circuit, measured, distributionAdvice, pickup, staging } = await import("./build/lib/circuits.js");
const {shipmentCheck}=await import("./build/lib/shipmentCheck.js");
{
  const ship={goods:["Steel","Bricks"],holds:2};
  const leg={from:"West",to:"East",goods:ship.goods.map((good,i)=>({good,tpm:i?2:1,ships:["Swift"]}))};
  const data={islands:["West","East"],islandSetups:{
    West:{stocks:{Steel:{stock:45,reserve:10,committed:3,sales:"both",harbour:0.5,trader:2,lap:5}}},
    East:{stocks:{Steel:{stock:38,capacity:50,target:40}}}
  }};
  const ledgers={West:[{name:"Steel",used:4,net:0},{name:"Bricks",used:2,net:0}],East:[]};
  const check=(minutes,s=ship)=>shipmentCheck(data,ledgers,leg,s,minutes);
  assert.equal(check().seconds,1500);
  assert.equal(check().required,undefined);
  assert.equal(check(25).required,2);
  assert.equal(check(26).required,3);
  assert.equal(check(26,{...ship,rt:10}).required,2);
  const [steel,bricks]=check(10).cargo;
  // 3 t/min of other use + 0.5 harbour, then 3 committed and 2 for a trader.
  assert.deepEqual([steel.load,steel.keep,steel.available,steel.room,steel.short],[10,40,5,2,true]);
  assert.equal(bricks.keep,0);
  assert.equal(bricks.available,undefined);
  assert.equal(check(10,{...ship,holds:undefined}).seconds,undefined);
  leg.goods[0].ships.push("Another");
  assert.equal(check(10).cargo[0].load,undefined);
  assert.equal(check(10).required,undefined);
  leg.goods[0].ships.pop();
  leg.goods[0].tpm=0;
  assert.equal(check(26).required,3);
  leg.goods[0].tpm=undefined;
  assert.equal(check(10).seconds,undefined);
}
const fleet = {ships:1, slots:1, tons:50, lap:15, interval:5};
const calls = ["Crown Falls","Full port","Project"].map((name,i)=>({name,free:[30,0,12][i],demand:0}));
assert.match(distributionAdvice("Pennytown","Bricks",[]),/Keep Bricks at Pennytown/);
assert.match(distributionAdvice("Pennytown","Bricks",calls.slice(0,1)),/direct run/);
assert.match(distributionAdvice("Pennytown","Bricks",calls),/visiting the stops in order/);
const pass = circuit(fleet,100,calls);
assert.deepEqual(pass.trips[0][0],{aboard:0,load:50,drops:[30,0,12],left:8,topUp:42});
assert.equal(pass.needed,3);
assert.equal(pass.efficiency,42/15);
assert.equal(circuit(fleet,100,calls,[8]).trips[0][0].load,42);
const three = circuit({...fleet,ships:3},200,calls);
assert.equal(three.ceiling,10);
assert.equal(three.gap,5);
assert.equal(three.delivered,42);
assert.equal(three.trips[2][0].left,50);
const limited = circuit({...fleet,ships:2,slots:2},64,
  [{name:"A",free:200,limit:20,demand:9},{name:"B",free:100,demand:9,targetRoom:10}],[50,8,0,12]);
assert.equal(limited.stock,0);
assert.equal(limited.trips[0][0].load,0);
assert.equal(limited.trips[0][1].load,42);
assert.equal(limited.trips[1][0].load,22);
assert.equal(limited.trips[1][1].load,0);
assert.equal(limited.stops[0].delivered,40);
assert.equal(limited.stops[1].delivered,94);
assert(limited.stops[1].exposed && limited.stops[1].overTarget);
assert.equal(circuit(fleet,undefined,calls).delivered,undefined);
assert.equal(circuit(fleet,50,[{...calls[0],free:undefined},calls[2]]).stops[1].delivered,undefined);
const stock = {stock:110,reserve:10,sales:"trader",trader:10,lap:10,committed:10};
const row = {used:2,net:4,name:"Bricks"};
assert.equal(pickup("Bricks",row,stock,15).available,60);
assert.equal(pickup("Bricks",row,stock).available,undefined);
assert.equal(measured(pickup("Bricks",row,{stock:40,reserve:15},15),100).available,10);
assert.equal(measured(staging("Bricks",row,{stock:0},15),100).available,0);
assert.equal(pickup("Soap",row,stock,15).available,0);
assert.equal(staging("Bricks",row,{...stock,target:80},15).available,30);
assert.equal(staging("Bricks",row,{...stock,stock:undefined},15).available,undefined);
assert.equal(staging("Bricks",row,{...stock,stock:0},15).available,0);
console.log("Verified full, partial, unknown and capped calls, independent ship slots, hub protection and fleet sizing");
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
await render("ships");
const initial = JSON.stringify(api.data);
await click("Distribution circuits");
assert.match(document.body.textContent,/Planned hub · Cape Trelawney/);
assert(!api.data.islands.includes("Future industrial island · Cape Trelawney"));
const intake = [...document.querySelectorAll("summary")].find(el=>el.textContent.includes("What should go to the hub?"));
assert(intake);
console.log(intake.textContent);
await pick("Circuit good","Bricks");
await pick("Circuit producer","Pennytown");
for (const name of ["St Matthew","Isla Del Islas","Taborime"]) await pick("Add circuit stop",name);
const ui = () => document.querySelector(".shipsView").textContent;
assert.match(ui(),/Check first/);
await input("Pennytown available after reserves and sales (t)",100);
await input("St Matthew free space override (t)",30);
await input("Isla Del Islas free space override (t)",0);
await input("Taborime free space override (t)",12);
await input("Producer circuit lap (min)",15);
await input("Desired visit gap (min)",5);
assert.match(ui(),/Return 8 t · Next pickup space 42 t/);
assert.match(ui(),/space 3 ships evenly/);
await input("Ships (default 1)",3);
assert.match(ui(),/Fleet ceiling10 t\/min/);
assert.match(ui(),/Outbound loads wait for settlement/);
assert.match(ui(),/at Future industrial island · Cape Trelawney · Available Check first/);
await pick("Circuit hub","St Matthew");
await input("Round trip to hub (min)",20);
await input("Hub circuit lap (min)",5);
assert.match(ui(),/Can unload now 30 t/);
assert.match(ui(),/at St Matthew · Available Check first/);
await input("St Matthew confirmed stock after protection (t)",20);
assert.match(ui(),/at St Matthew · Available 20 t/);
await click("Move Taborime earlier");
assert.match(ui(),/Pennytown → St Matthew → Taborime → Isla Del Islas → Pennytown/);
assert.equal(label("Producer circuit lap (min)").value,"");
await pick("Circuit good","Timber");
assert.match(label("Circuit hub").textContent,/St Matthew/);
await pick("Circuit producer","St Matthew");
assert.match(ui(),/without a separate trip/);
await pick("Circuit hub","Future industrial island · Cape Trelawney");
await click("Cargo planner");
await click("Distribution circuits");
assert.match(ui(),/Planned hub · Cape Trelawney/);
assert.equal(JSON.stringify(api.data),initial);
if (!process.argv.includes("--stdin")) {
  const { residentGoods, destination } = await import("./build/lib/distribution.js");
  const { settledLedgers } = await import("./build/lib/settlement.js");
  const { surplusTrades } = await import("./build/lib/surplus.js");
  const { parseSetups } = await import("./build/lib/islandSetup.js");
  for (const good of ["Fish","Hot Sauce","Clay","Grain","Wool","Beer","Work Clothes"]) assert(residentGoods.has(good));
  assert(!residentGoods.has("Wood"));
  await act(async()=>api.makeOn("Grain","Taborime","Pennytown"));
  await pick("Central distribution island","St Matthew");
  assert.equal(destination(api.data,"Timber"),"St Matthew");
  assert.equal(destination(api.data,"Wood"),"St Matthew");
  await click("All surplus");
  await pick("Add distribution good","Wood");
  assert.equal(destination(api.data,"Wood"),"St Matthew");
  assert.equal(destination(api.data,"Timber"),undefined);
  await click("Central distribution · On");
  assert.equal(destination(api.data,"Fish"),undefined);
  await click("Central distribution · Off");
  assert.equal(destination(api.data,"Wood"),"St Matthew");
  await pick("Central distribution island","Taborime");
  assert.equal(destination(api.data,"Wood"),"Taborime");
  assert.equal(api.data.islandSetups["St Matthew"].distribution,undefined);
  assert.deepEqual(parseSetups(api.data.islandSetups).Taborime.distribution,{enabled:true,extras:["Wood"],selective:true});
  await click("Remove Wood from distribution");
  assert.equal(destination(api.data,"Wood"),undefined);
  await click("Transfer Grain through Taborime to Pennytown");
  assert(!api.data.islandLinks.find(l=>l.good==="Grain").make);
  await pick("Goods from hub","Ponchos");
  await pick("Hub delivery destination","Pennytown");
  await click("Record shipment");
  const ponchos = api.data.islandLinks.find(l=>l.good==="Ponchos");
  assert.deepEqual(ponchos,{good:"Ponchos",from:"Taborime",to:"Pennytown"});
  await click("Record shipment of Fish from Taborime to Pennytown");
  const row = (d,n) => settledLedgers(d,"anno1800",true)[n].find(r=>r.name==="Fish");
  assert(row(api.data,"Pennytown").net < 0);
  assert.equal(row(api.data,"Pennytown").imp[0].tpm,0);
  assert.equal(row(api.data,"Taborime"),undefined);
  // One fishery makes 2 t/min. Cap the feeder at half the actual gap,
  // then remove the cap and verify all unrequested cargo stays at the hub.
  const d = {...api.data, islandChecks: { ...api.data.islandChecks, "St Matthew":[{t:"Fishery",done:true,n:10}] }};
  const gap = -row(d,"Pennytown").net;
  const feeder = {good:"Fish",from:"St Matthew",to:"Taborime"};
  const suggestions = surplusTrades(d,settledLedgers(d,"anno1800",true),d.islandLinks);
  assert.deepEqual(suggestions.filter(s=>s.good==="Fish"),[{...feeder,tpm:20}]);
  const partial = {...d,islandLinks:[...d.islandLinks,{...feeder,tpm:gap/2}]};
  assert(Math.abs(row(partial,"Pennytown").net + gap/2)<1e-9);
  assert.equal(row(partial,"Taborime").net,0);
  const repeated = {...partial,ships:[{from:"St Matthew",to:"Taborime",cargo:["Fish"]}]};
  assert.equal(row(repeated,"Pennytown").net,row(partial,"Pennytown").net);
  const split = {...d,islandLinks:[...d.islandLinks,feeder,{good:"Fish",from:"Taborime",to:"Isla Del Islas"}],
    islandPop:{...d.islandPop,"Isla Del Islas":{farmers:100}}};
  assert.equal(row(split,"Isla Del Islas").net,0);
  assert(row(split,"Taborime").net < 20-gap);
  assert(row(split,"Taborime").net > 0);
  const policies = {...d,islandSetups:{...d.islandSetups,"St Matthew":{
    stocks:{Beer:{policy:"local"},Fish:{sales:"harbour",harbour:3}},importOnly:["Hops"]}}};
  assert.equal(destination(policies,"Hops"),"Taborime");
  const stockRows = { "St Matthew":["Fish","Beer","Work Clothes","Hops"].map(name=>({name,net:5,produced:5,used:0})) };
  assert.deepEqual(surplusTrades(policies,stockRows,[]).map(s=>[s.good,s.tpm]),[["Fish",2],["Work Clothes",5],["Hops",5]]);
  for (const islandLinks of [[...d.islandLinks,feeder],[feeder,...d.islandLinks]]) {
    const full = {...d,islandLinks};
    assert.equal(row(full,"Pennytown").net,0);
    assert.equal(row(full,"Taborime").net,20-gap);
    assert.equal(row(full,"St Matthew").net,0);
  }
  const { projectedCargo } = await import("./build/lib/surplus.js");
  const cargo = projectedCargo(d,settledLedgers(d,"anno1800",true),suggestions);
  assert.equal(cargo.find(s=>s.from==="Taborime" && s.to==="Pennytown" && s.good==="Fish").tpm,gap);
  assert.equal(row(d,"Pennytown").net,-gap);
  const pool = {...d,islandLinks:[],islandSetups:{Taborime:{distribution:{enabled:true,extras:[]}}}};
  const wood = net => [{name:"Wood",net,produced:Math.max(net,0),used:Math.max(-net,0)}];
  const shortages = { Pennytown:wood(3), "St Matthew":wood(2), Taborime:wood(-1), "Isla Del Islas":wood(-7) };
  const pooled = projectedCargo(pool,shortages,surplusTrades(pool,shortages,[]));
  assert.deepEqual(pooled.filter(s=>s.from==="Taborime"),[{good:"Wood",from:"Taborime",to:"Isla Del Islas",tpm:4}]);
  assert.equal(pooled.filter(s=>s.to==="Taborime").length,2);
  await render("distribution");
  if (!destination(api.data,"Steel")) await click("All surplus");
  await pick("Island goods","Pennytown");
  const table = () => label("Pennytown goods");
  assert(!label("Export surplus Ponchos from Pennytown"));
  assert(!label("Allow deliveries of Ponchos to Pennytown"));
  assert(!label("Export surplus Fish from Pennytown"));
  assert(!label("Allow deliveries of Bricks to Pennytown"));
  const links = JSON.stringify(api.data.islandLinks);
  await input("Search island goods","Bricks");
  assert.equal(table().querySelectorAll('[role="checkbox"]').length,1);
  await click("Export surplus Bricks from Pennytown");
  await input("Search island goods","Fish");
  await click("Allow deliveries of Fish to Pennytown");
  const rules = parseSetups(api.data.islandSetups).Pennytown;
  assert.deepEqual(rules.keepLocal,["Bricks"]);
  assert.deepEqual(rules.noPool,["Fish"]);
  assert.equal(JSON.stringify(api.data.islandLinks),links);
  await input("Search island goods","");
  await pick("Island goods","St Matthew");
  assert.equal(label("St Matthew goods").querySelectorAll('[role="checkbox"]').length,0);
  await pick("Island goods","Pennytown");
  await click("Export surplus Bricks from Pennytown");
  await click("Record shipment of Bricks from Pennytown to Taborime");
  assert(!label("Export surplus Bricks from Pennytown"));
  await pick("Island goods","Taborime");
  assert(settledLedgers(api.data,"anno1800").Taborime.some(r=>r.name==="Bricks" && r.net>0));
  assert(!label("Export surplus Bricks from Taborime"));
  assert(!label("Allow deliveries of Bricks to Taborime"));
  const ow="Old World & Cape Trelawney";
  const routesBefore=JSON.stringify([api.data.islandLinks,api.data.ships]);
  await pick("Hub for New World","St Matthew");
  await pick("Hub for "+ow+" · Agriculture","Isla Del Islas");
  await pick("Hub for "+ow+" · Luxury goods","Pennytown");
  assert.equal(destination(api.data,"Coffee"),"St Matthew");
  assert.equal(destination(api.data,"Ponchos"),"St Matthew");
  assert.equal(destination(api.data,"Grain"),"Isla Del Islas");
  assert.equal(destination(api.data,"Beer"),"Pennytown");
  assert.equal(destination(api.data,"Steel"),"Taborime");
  assert.equal(destination(api.data,"Wood"),"Taborime");
  const storedRules=parseSetups(api.data.islandSetups).Taborime.distribution;
  assert.deepEqual(storedRules.hubs,{nw:"St Matthew","ow/agriculture":"Isla Del Islas","ow/luxury":"Pennytown"});
  const luxuries=label("Hub for "+ow+" · Luxury goods").parentElement.parentElement.querySelector("details");
  await act(async()=>{
    luxuries.open=true;
    luxuries.dispatchEvent(new dom.window.Event("toggle"));
  });
  await pick("Hub for Beer","St Matthew");
  assert.equal(destination(api.data,"Beer"),"St Matthew");
  await act(async()=>api.setDistribution("Isla Del Islas",[]));
  assert.equal(destination(api.data,"Steel"),"Isla Del Islas");
  assert.equal(destination(api.data,"Beer"),"St Matthew");
  assert.equal(destination(api.data,"Pocket Watches"),"Pennytown");
  await act(async()=>api.setDistribution("Taborime",[]));
  await pick("Hub for Beer","Inherit · Pennytown");
  assert.equal(destination(api.data,"Beer"),"Pennytown");
  const byGood={...storedRules,hubs:{...storedRules.hubs,Beer:"St Matthew",Fish:"Isla Del Islas"}};
  const multi={...d,islandSetups:{...d.islandSetups,Taborime:{distribution:byGood}}};
  assert.equal(destination(multi,"Beer"),"St Matthew");
  const fishLinks=[{good:"Fish",from:"Isla Del Islas",to:"Pennytown"},{good:"Fish",from:"St Matthew",to:"Isla Del Islas"}];
  assert.equal(row({...multi,islandLinks:fishLinks},"Pennytown").net,0);
  assert.equal(row({...multi,islandLinks:fishLinks},"Isla Del Islas").net,20-gap);
  const emptyMulti={...multi,islandLinks:[]};
  const fullMulti=settledLedgers(emptyMulti,"anno1800",true);
  const preview=projectedCargo(emptyMulti,fullMulti,surplusTrades(emptyMulti,fullMulti,[]));
  assert(!preview.some(l=>l.good==="Fish" && l.to==="Pennytown"), "Pennytown can fish locally");
  const chosenFish={...emptyMulti,islandSetups:{...emptyMulti.islandSetups,Pennytown:{importOnly:["Fish"]}}};
  assert.equal(projectedCargo(chosenFish,fullMulti,surplusTrades(chosenFish,fullMulti,[]))
    .find(l=>l.good==="Fish" && l.to==="Pennytown").from,"Isla Del Islas");
  assert.equal(JSON.stringify([api.data.islandLinks,api.data.ships]),routesBefore);
  await pick("Hub for New World","Inherit · Taborime");
  await pick("Hub for "+ow+" · Agriculture","Inherit · Taborime");
  await pick("Hub for "+ow+" · Luxury goods","Inherit · Taborime");
  assert.equal(destination(api.data,"Beer"),"Taborime");
  console.log("Verified regional hubs, agriculture, luxuries, overrides, and pooled deliveries");
  const finalStop="Final trader from Taborime to Pennytown";
  const beforeStops=JSON.stringify([api.data.ships,api.data.islandLinks]);
  await pick(finalStop,"Sir Archibald Blake · Old World");
  assert.deepEqual(parseSetups(api.data.islandSetups).Taborime.traderStops,[{to:"Pennytown",trader:"archie"}]);
  assert.match(label("Final trader stops").textContent,/Keep for Taborime · [^·]*Bricks/);
  assert.equal(JSON.stringify([api.data.ships,api.data.islandLinks]),beforeStops);
  const original = api.saveId;
  await act(async()=>api.addSave("Old World trial"));
  assert.equal(destination(api.data,"Steel"),undefined);
  await act(async()=>api.setSave(original));
  assert.deepEqual(api.data.islandSetups.Pennytown.noPool,["Fish"]);
  assert.match(label(finalStop).textContent,/Archibald/);
  await pick(finalStop,"No trader · return directly");
  assert.equal(api.data.islandSetups.Taborime.traderStops,undefined);
  await pick("Island goods","Pennytown");
  await click("Allow deliveries of Fish to Pennytown");
  await act(async()=>{
    api.setIslandRegion("St Matthew","ow");
    api.setIslandPop("St Matthew","farmers",500);
    api.addIslandCheck("St Matthew","Fishery",10);
  });
  assert(label("Allow deliveries of Fish to Pennytown"));
  await act(async()=>api.addIslandLink("Fish","St Matthew","Taborime"));
  assert(Math.abs(settledLedgers(api.data,"anno1800").Pennytown.find(r=>r.name==="Fish").net)<1e-9);
  assert(!label("Allow deliveries of Fish to Pennytown"));
  assert(!label("Export surplus Fish from Pennytown"));
  // One save creates both the ship and its route, even before stock arrives.
  const priorLinks = JSON.stringify(api.data.islandLinks);
  assert(label("Load Wood") || label("Find cargo"));
  await click("+ Add ship");
  await input("Shipment ship name","Swift");
  await input("Find cargo","Wood");
  await click("Load Wood");
  await input("Find cargo","Schnapps");
  await click("Load Schnapps");
  await input("Find cargo","Sails");
  assert(label("Load Sails").disabled);
  assert(!api.data.ships.some(s=>s.name==="Swift"));
  await click("Send to Taborime");
  assert.doesNotMatch(label("Quick shipment").textContent,/After two drops at Taborime/);
  assert(!label("Swift previous drop"),"no timing reminder without resident demand");
  const swift = api.data.ships.find(s=>s.name==="Swift");
  assert.deepEqual(swift,{name:"Swift",type:"Schooner",doing:"Trade route",from:"Pennytown",to:"Taborime",cargo:["Wood","Schnapps"]});
  assert.equal(JSON.stringify(api.data.islandLinks),priorLinks);
  await act(async()=>api.addShip("Gull","Schooner"));
  await pick("Choose ship","Gull");
  await input("Find cargo","Bricks");
  await click("Load Bricks");
  await input("Find cargo","Sails");
  await click("Load Sails");
  await pick("Shipment destination","St Matthew");
  await click("Send to St Matthew");
  assert.deepEqual(api.data.ships.find(s=>s.name==="Gull"),{name:"Gull",type:"Schooner",doing:"Trade route",from:"Pennytown",to:"St Matthew",cargo:["Bricks","Sails"]});
  assert.deepEqual(api.data.ships.find(s=>s.name==="Swift"),swift);
  const recorded = label("Recorded shipments").textContent;
  assert.match(recorded,/Pennytown → Taborime.*Swift.*Wood.*Schnapps/);
  assert.match(recorded,/Pennytown → St Matthew.*Gull.*Bricks.*Sails/);
  assert(recorded.includes("Estimated per minute"));
  await click("+ Add ship");
  await input("Find cargo","Fish");
  await click("Load Fish");
  await click("Send to St Matthew");
  const index=api.data.ships.findIndex(s=>s.name==="Schooner #1");
  assert(index>=0);
  await act(async()=>api.setShip(index,{rt:12,laps:[11,13]}));
  const originalHull=api.data.ships[index];
  await act(async()=>api.setShip(index,{name:"Willow"}));
  assert.deepEqual(api.data.ships[index],{...originalHull,name:"Willow"});
  assert.deepEqual(originalHull.cargo,["Fish"]);
  const beforeCheck=JSON.stringify(api.data);
  const trial="Trial time Pennytown to St Matthew";
  const details=label(trial).closest("details");
  assert(!details.open);
  await act(async()=>details.querySelector("summary").click());
  await input(trial,"10:99");
  assert(details.querySelector('[role="alert"]'));
  await input(trial,"10:00");
  assert.match(details.textContent,/10 min trial/);
  assert.equal(JSON.stringify(api.data),beforeCheck);
  await render("ships");
  await click("Distribution circuits");
  await pick("Circuit good","Bricks");
  await pick("Circuit producer","Taborime");
  await pick("Add circuit stop","St Matthew");
  await pick("Add circuit stop","Pennytown");
  await pick("Producer circuit final trader","Emperor Ketema · Enbesa");
  assert.match(ui(),/Sell remaining/);
  assert.deepEqual(parseSetups(api.data.islandSetups).Taborime.traderStops,
    [{to:"Pennytown",via:["St Matthew"],trader:"ketema"}]);
  assert(!label("Direct run final trader").textContent.includes("Ketema"));
  console.log("Verified final trader after multiple calls");
  console.log("Verified checkbox cargo, slot limits, new and existing ships and destination changes");
  console.log("Verified a delivery removes the covered shortage");
  console.log("Verified island policies, existing routes and separate saves");
  console.log("Verified saved central distribution, feeder order, caps, no phantom supply and retained stock");
}
await act(async()=>r.unmount());
console.log("Verified producer, hub, manual counts, reordering and unchanged save in Ships");
if (!process.argv.includes("--stdin")) {
  localStorage.clear();
  const {PlannerMenu,screenFor}=await import("./build/components/PlannerMenu.js");
  const {faHouse}=await import("./build/lib/fa.js");
  const {GoTo}=await import("./build/components/GoTo.js");
  const {residentRate,journeyCheck}=await import("./build/lib/journey.js");
  const {routeBoard}=await import("./build/lib/routes.js");
  const {shippingPlan}=await import("./build/lib/shipping.js");
  const good="Work Clothes", from="Manchester", via=["Manola"], to="St Matthew";
  const ship={name:"Clothing",type:"Schooner",from,to,via,doing:"Trade route",cargo:[good],rt:46,laps:[43,49]};
  const links=[...via,to].map(to=>({from,to,good}));
  const islands=[from,...via,to];
  const setups={Manchester:{traderStops:[{to,via,trader:"isabel"}]}};
  const data={islands,islandSetups:setups,islandLinks:links,ships:[ship]};
  const supply={name:good,net:0.694,produced:2.044,used:1.35,exp:[{to:"Manola",tpm:0.945},{to,tpm:0.405}],imp:[{from:"Home",tpm:2.044}]};
  const dest=res=>[{name:good,net:0,res,used:res,produced:res,imp:[{from,tpm:res}]}];
  const ledgers={Manchester:[supply],Manola:dest(0.945),"St Matthew":dest(0.405)};
  const holds={Schooner:2};
  const board=routeBoard({links,ships:[ship],ledgers,islands,tradeJob:"Trade route",holds,slotTons:50});
  const refs=board.legs.flatMap(l=>l.ships);
  assert.equal(refs.length,1);
  assert.equal(refs[0].load.slots,2);
  assert.equal(board.issues,0);
  const plans=shippingPlan({board,ledgers,fleet:[ship],holds,tons:50,hub:"",suggestions:[],extraType:"Schooner",estimates:{},setups}).plans;
  assert.equal(plans.length,1);
  assert.equal(plans[0].trader.id,"isabel");
  assert.equal(plans[0].loads.length,1);
  const inspect=()=>journeyCheck(data,ledgers,board,refs[0],from,to,50);
  assert.deepEqual(inspect().cargo[0].drops.map(x=>x.load),[47,20]);
  assert.equal(inspect().slots,2);
  assert.equal(inspect().cargo[0].short,0);
  assert(Math.abs(residentRate(ledgers,"Home",from,good)-1.35)<1e-8);
  supply.net=-0.5;
  assert.equal(inspect().cargo[0].short,0.5);
  supply.net=0.694;
  refs[0].rt=80;
  assert.equal(inspect().slots,3);
  console.log("Verified one schooner, two drop-offs, a sale, alternative supply and speed limits");
  for (const [key,value] of Object.entries({...data,islandRegions:{Manchester:"ow",Manola:"nw","St Matthew":"nw"},
    islandPop:{Manchester:{farmers:500},Manola:{jornaleros:630},"St Matthew":{jornaleros:270}},
    popCfg:{supply:Object.fromEntries([to,...via].map(n=>[n,{basic:true,wants:"all",lifestyle:"all"}]))}}))
    localStorage.setItem("anno_"+key.replace(/[A-Z]/g,s=>"_"+s.toLowerCase()),JSON.stringify(value));
  function MenuTest(){
    const [section,move]=React.useState("tasks");
    const [jump,send]=React.useState();
    const pages=[["islands","Islands"],["tasks","Tasks"],["distribution","Distribution"],["ships","Trade & Ships"]];
    const [screen,show]=React.useState("");
    const [destination,select]=React.useState();
    const pick=t=>{select(t);move(t.view);show(screenFor(t.view,t.anchor)??"");send(t)};
    return React.createElement(React.Fragment,null,
      React.createElement(PlannerMenu,{pages:pages.map(p=>[...p,faHouse]),shown:section,working:"Manchester",select:pick}),
      React.createElement(GoTo,{pages,pick}),
      React.createElement(TrackerView,{section,screen,destination,selectDestination:pick,go:move,jump,onJump:()=>send(),calcState:E.DEFAULT_STATE}));
  }
  r=createRoot(document.getElementById("root"));
  await act(async()=>r.render(React.createElement(S.AppProviders,null,React.createElement(MenuTest))));
  async function jumpTo(q,name){
    await click("Go to");
    await input("Find a screen",q);
    const match=[...document.querySelectorAll("[cmdk-item]")].find(x=>x.textContent===name);
    assert(match,"No result for "+q);
    await act(async()=>match.click());
  }
  async function menuPick(title,item) {
    const trigger=[...document.querySelectorAll("#appnav button")].find(b=>b.textContent===title);
    await act(async()=> {
      trigger.focus();
      trigger.dispatchEvent(new dom.window.KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true}));
    });
    const entries=[...document.querySelectorAll('[role="menu"] [role="menuitem"]')];
    const hit=entries.find(e=>e.textContent===item);
    assert(hit,"Missing menu entry "+item);
    await act(async()=>hit.click());
    assert.equal(trigger.getAttribute("aria-current"),"page");
    return entries.map(e=>e.textContent);
  }
  const items=await menuPick("Islands","Manchester");
  assert.deepEqual(items.slice(-3),["Manchester","Manola","St Matthew"]);
  await menuPick("Tasks","Notes");
  assert(document.querySelector('#taskNotes[data-slot="panel"] input'));
  assert(!document.querySelector(".taskBoard, #taskpop"));
  await menuPick("Tasks","Residents");
  assert(document.querySelector('#taskpop[data-slot="panel"] .taskpoprow'));
  assert(!document.querySelector(".taskBoard, #taskNotes"));
  await menuPick("Trade","Distribution overview");
  assert(!document.querySelector("#goto-send, #goto-hubs"));
  await click("Record a shipment");
  assert(document.getElementById("goto-send"));
  await menuPick("Trade","Hubs by region and goods");
  assert(document.querySelector('#goto-hubs[data-slot="panel"] button'));
  assert(!document.querySelector("#goto-send, #goto-strategy, #goto-recorded"));
  await menuPick("Trade","Cargo planner");
  assert(document.querySelector('.shipsView [aria-current="location"]').textContent.includes("Cargo planner"));
  console.log("Verified ordered dropdowns, keyboard open and section switching");
  await jumpTo("timings","Journey times and route checks");
  assert(label("Route checks").open);
  assert.match(label("Route checks").textContent,/Manola 47 t · St Matthew 20 t/);
  await jumpTo("hub","Hubs by region and goods");
  assert(document.querySelector('#goto-hubs[data-slot="panel"] button'));
  assert(!document.querySelector("#goto-send, #goto-strategy, #goto-recorded"));
  await jumpTo("cargo","Cargo planner");
  assert(document.querySelector('.shipsView [aria-current="location"]').textContent.includes("Cargo planner"));
  await jumpTo("clothing","Manchester → Manola → St Matthew");
  assert(document.querySelector('.shipsView [aria-current="location"]').textContent.includes("Trade routes"));
  await act(async()=>r.unmount());
  console.log("Verified Go to opens timing checks, hub settings, cargo planner and named routes");
}
