// Run with node tests/a7s.test.mjs [optional path to a real single-player save].
// The private save never goes into test fixtures or the application bundle.
import { deflateSync } from "node:zlib";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import Module from "node:module";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { radixEnv } from "./radix-env.mjs";

execSync("npx tsc -p tests/tsconfig.quests.json", { stdio: "inherit" });
const require = createRequire(import.meta.url);
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  return resolve.call(
    this,
    req.startsWith("@/") ? fileURLToPath(new URL("./build/" + req.slice(2), import.meta.url)) : req,
    ...rest,
  );
};
const dom = new JSDOM("<div id='root'></div>", { url: "https://test.invalid/" });
radixEnv(dom);
Object.assign(global, {
  window: dom.window,
  document: dom.window.document,
  localStorage: dom.window.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
  fetch: async () => {
    throw Error("offline");
  },
});
Object.defineProperty(global, "navigator", { value: dom.window.navigator, configurable: true });
const { AppProviders, useCompanion, makeSaveExport, parseSaveExport } = require("./build/lib/store");
const { Overview } = require("./build/components/Overview");
const { settledLedgers } = require("./build/lib/autotasks");
const parser = require("./build/lib/a7s");
await assert.rejects(parser.readA7s(new Blob(["bad"])));
const put = (key, value) => localStorage.setItem("anno_" + key, JSON.stringify(value));
put("islands", ["Port", "Away"]);
put("island_checks", {
  Port: [
    { t: "Fishery", done: true, n: 5, off: true },
    { t: "Bakery", done: true },
    { t: "My note", done: true },
  ],
  Away: [{ t: "Mill", done: true }],
});
put("island_pop", { Port: { farmers: 10, artisans: 5 } });
put("quests", [
  { t: "Port: reach 100 Farmers", note: "Next unlock — test" },
  { t: "Port: visit harbour", w: true, wq: ["Port: reach 100 Farmers"] },
  { t: "Port: finished", note: "Next unlock — test", done: true },
  { t: "Away: reach 50 Farmers", note: "Next unlock — test" },
]);
let tracker, focus;
function Render() {
  tracker = useCompanion();
  focus = require("./build/components/TaskFocus").useTaskFocus();
  return React.createElement(Overview, {
    focus, suggestions: [],
    ledgers: settledLedgers(tracker.data, tracker.game),
    fullLedgers: settledLedgers(tracker.data, tracker.game, true),
    routes: { legs: [], issues: 0 },
    go() {},
    review() {},
  });
}
const root = createRoot(document.querySelector("#root"));
await act(async () => root.render(React.createElement(AppProviders, null, React.createElement(Render))));
// A tiny two-island FileDB archive. Include a competing player's island
// and a blueprint to guard against counting every object on the map.
function fixture(pop = 30, fleet = false, renamed = false, map) {
  const uint = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    return b;
  };
  const zero = Buffer.alloc(8);
  function db(root) {
    const branches = new Map(),
      leaves = new Map();
    function encode([name, ...children]) {
      const leaf = !Array.isArray(children[0]) && children.length > 0;
      const table = leaf ? leaves : branches;
      if (!table.has(name))
        table.set(name, name === "entry" ? 1 : name === "key" ? 32768 : table.size + (leaf ? 32769 : 2));
      const tag = uint(table.get(name));
      if (!leaf) return Buffer.concat([uint(0), tag, ...children.map(encode), zero]);
      const bytes = typeof children[0] === "number" ? uint(children[0]) : children[0];
      return Buffer.concat([uint(bytes.length), tag, bytes, Buffer.alloc((8 - (bytes.length % 8)) % 8)]);
    }
    function dictionary(t) {
      return Buffer.concat([
        uint(t.size),
        ...Array.from(t.values(), (id) => uint(id).subarray(0, 2)),
        ...Array.from(t.keys(), (k) => Buffer.from(k + "\0")),
      ]);
    }
    const body = Buffer.concat([encode(root), zero]);
    const a = dictionary(branches),
      b = dictionary(leaves);
    return Buffer.concat([
      body,
      a,
      b,
      uint(0),
      uint(body.length),
      uint(body.length + a.length),
      uint(8),
      uint(0xfffffffd),
    ]);
  }
  const area = (id, ...objs) => [
    "AreaManager_" + id,
    ["AreaObjectManager", ["GameObject", ["objects", ...objs]]],
  ];
  const visit = (minutes, tons, finalized = 1, route = 1, hull = 100441) => [
    "entry", ["Trader", ["id", 0]], ["RouteID", route], ["TraderShip", hull],
    ["ExecutionTime", Buffer.concat([uint(minutes * 60000), uint(0)])], ["Finalized", finalized],
    ["TradedGoods", ["entry", ["GoodGuid", route === 3 ? 1010205 : 1010207], ["GoodAmount", tons >>> 0]]],
  ];
  const info = (name, owner) => [
    "entry",
    ["CityName", Buffer.from(name, "utf16le")],
    ...(fleet && name === "Empty" ? [["PassiveTrade", ["History", ["TradeRouteEntries",
      ["key", 1], ["entry", visit(12, 30), visit(2, 100), visit(6, 20), visit(13, 40, 0),
        visit(15, 50, 1, 1, 100438)],
      ["key", 3], ["entry", visit(1, 20, 1, 3, 100660), visit(8, 10, 1, 3, 100660)],
    ]]]] : []),
    ["Owner", ["id", owner]],
  ];
  const fish = ["entry", ["guid", 1010278]];
  const post = (x, ...flags) => ["entry", ["guid", 100510],
    ["Position",Buffer.from(new Float32Array([x, 1, 215.5]).buffer)],
    ["LoadingPier"], ["Warehouse"], ...flags];
  const id = n => Buffer.concat([uint(n), uint(0x200001)]);
  const socket = guid => ["ItemContainer", ["SocketContainer", ["SocketItems", ["entry", ["GUID", guid]]]]];
  const hull = (name, owner, n) => ["entry", ["guid", 100441], ["StateBits", 22],
    owner ? ["ParticipantID", ["id", owner]] : ["ParticipantID"],
    ["Nameable", ["VehicleName", Buffer.from(name, "utf16le")]],
    ["MetaPersistent", ["MetaID", id(n)]], socket(191991)];
  const station = (area, product, load) => ["entry", ["AreaID", area], ["GoodInfos",
    ["entry", ["ProductGUID", product], ["Amount", 50], ...(load ? [] : [["IsLoading", 0]])]]];
  const route = (n, owner, charter, product) => ["entry", ["ID", n], ["Owner", ["id", owner]], ["Type", ["id", charter]],
    ["Ships", id(n)], ["Name", Buffer.from("Shuttle", "utf16le")],
    ["Stations", station(7, product, true), station(8, product, false), station(9, product, false)]];
  const session = db([
    "GameSessionManager",
    ["MapTemplate", ...[0,192].map((x,i)=>["TemplateElement",["Element",
      ["MapFilePath", Buffer.from("data/moderate_s_0"+(i+2)+".a7m","utf16le")],
      ["Position",Buffer.concat([uint(x),uint(128)])]]])],
    [
      "AreaManagers",
      area(
        7,
        post(50, ["ModuleOwner"]), post(9, ["StateBits", 1]), post(100.5),
        fish,
        fish,
        ["entry", ["guid", 100451]],
        ["entry", ["guid", 1010278], ["StateBits", 1]],
        ["entry", ["guid", 1010343], ["Residence7", ["ResidentCount", pop]]],
      ),
      area(8, post(300.5), ...(fleet ? [["entry", ["guid", 101284], ...(renamed ? [] : [socket(190628)])]] : [])),
      ...(fleet ? [area(2, hull(renamed ? "Heron" : "Swift", 0, 1), hull("NPC", 8, 2))] : []),
      area(9, fish),
    ],
    ["AreaInfo", ["key", 7], info("PORT", 0), ["key", 8], info("Empty", 0), ["key", 9], info("NPC", 22)],
  ]);
  const capital = (region, file, slots) => [
    ["key", region], ["entry", ["SessionData", ["BinaryData", db(["GameSessionManager",
      ["MapTemplate", ["TemplateElement", ["Element",
        ["MapFilePath", Buffer.from("data/" + file + ".a7m", "utf16le")],
        ["MineSlotMapping", ...slots.flatMap((guid, i) => [["key", id(i)], ["key", guid]])]]],
        ["TemplateElement", ["Element", ["MapFilePath", Buffer.from("other.a7m", "utf16le")],
          ["MineSlotMapping", ["key", id(1)], ["key", 101061]]]]]])]]]
  ];
  const data = db([
    "MetaGameManager", ["GameCount", 10000],
    ...(fleet ? [["SessionTradeRouteManager", ["RouteMap", route(1, 0, 0, 1010207),
      route(2, 8, 0, 1010214), route(3, 0, 1, 1010205)]]] : []),
    ["GameSessions", ["key", 180023], ["entry", ["SessionDesc", ["MapGeneratorSettings", ["RandomSeed", map?.seed ?? 15]]], ["SessionData", ["BinaryData", map?.early ? db(["GameSessionManager"]) : session]]],
      ...(map && !map.early ? [...capital(110934, "moderate_c_01", [101061, 101061, 101061, ...Array(8).fill(102498)]),
        ...capital(180025, "colony01_c_01", [...Array(map.clay).fill(101061), ...Array(map.oil).fill(101062)])] : [])],
  ]);
  const body = Buffer.concat([deflateSync(data), deflateSync(Buffer.alloc(0)), uint(data.length)]);
  const header = Buffer.alloc(792),
    directory = Buffer.alloc(592);
  header.write("Resource File V2.2");
  header.writeUInt32LE(header.length + body.length + 560, 784);
  directory.write("data.a7s", "utf16le");
  directory.writeUInt32LE(header.length, 520);
  directory.writeUInt32LE(body.length, 528);
  directory.writeUInt32LE(1, 564);
  directory.writeUInt32LE(560, 568);
  directory.writeUInt32LE(header.length + body.length + directory.length, 584);
  return new File([header, body, directory], "example.a7s");
}
async function drop(file) {
  const button = document.querySelector('[aria-label="Import Anno 1800 save"] button');
  const ev = new dom.window.Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "dataTransfer", { value: { files: [file] } });
  await act(async () => button.dispatchEvent(ev));
  for (let i = 0; i < 120 && document.body.textContent.includes("Reading save…"); i++)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 40)));
}
async function apply(label = "Update ") {
  const button = Array.from(document.querySelectorAll("button")).find((b) =>
    b.textContent.startsWith(label),
  );
  assert.ok(button, document.body.textContent.slice(0, 180));
  await act(async () => button.click());
}
const early = fixture(30,false,false,{early:true,seed:0});
assert.equal((await parser.readCapitalMap(early)).seed,0);
await assert.rejects(parser.readA7sSnapshot(early));
const compareFiles = [
  fixture(30,false,false,{seed:42,clay:0,oil:20}),
  fixture(30,false,false,{seed:17,clay:4,oil:9}),
  fixture(), new File(["broken"],"bad.a7s"),
];
const missingClay = await parser.readA7sSnapshot(compareFiles[0]);
assert.deepEqual(missingClay.crown,{oil:8,clay:3});
assert.deepEqual(missingClay.manola,{oil:20,clay:0});
await apply("Compare seeds");
const comparison = document.querySelector('[aria-label="Compare Anno saves"]');
Object.defineProperty(comparison, "files", {value: compareFiles});
await act(async()=> comparison.dispatchEvent(new dom.window.Event("change", {bubbles:true})));
for(let i=0;i<100 && !document.body.textContent.includes("bad.a7s");i++)
  await act(async()=>new Promise(resolve=>setTimeout(resolve,30)));
const results = document.querySelector('[aria-label="Capital deposits"]');
assert.equal(results.querySelector("tbody strong").textContent,"17");
assert.match(results.textContent,/No clay on Manola/);
assert.match(results.textContent,/Incomplete map/);
assert.match(document.body.textContent,/1 of 3 meet both/);
assert.match(document.body.textContent,/Couldn’t read bad.a7s/);
await apply("Clear comparisons");
await apply("Hide seed comparison");
await drop(fixture());
assert.equal(tracker.data.islandPop.Port.farmers, 10);
await apply();
const d = tracker.data;
assert.deepEqual(d.islandPop.Port, { farmers: 30 });
assert.deepEqual(d.islandSetups.Port.port, {area:7, seed:15, region:"ow", x:100.5, y:215.5, passages:[],
  island:{file:"moderate_s_02", x:0, y:128, size:192}});
const { matchIslands } = require("./build/lib/a7sMerge");
const renamed = (await parser.readA7sSnapshot(fixture())).islands;
renamed[0].name = "Empty";
renamed[1].name = "Port";
renamed[0].port.x += 20;
assert.deepEqual(matchIslands(d,renamed).map(m=>m.target),["Port","Empty"]);
renamed[0].name = "Renamed";
renamed[0].port.seed = 16;
assert.equal(matchIslands(d,renamed)[0].target,"Renamed");
const { readPassages, distance, lapHint, collectionLoop, parsePort } = require("./build/lib/portMap");
const home = {name:"Port",...d.islandSetups.Port.port,passages:[]};
const away = {name:"Empty",...d.islandSetups.Empty.port,passages:[]};
const far = {...away,area:10,x:500.5,name:"Other",passages:[]};
assert.equal(distance(home,away),200);
assert.equal(distance(home,{...away,region:"ct"}),Infinity);
assert.equal(distance(home,{...away,seed:16}),Infinity);
assert.equal(parsePort({...home,x:NaN}),undefined);
const tour = collectionLoop(home,[far,away]);
assert.equal(tour.length,800);
assert.equal(tour.separate,1200);
const visits = [7,8,7,8].map((area,i)=>({area,hull:1,time:[1,3,6,8][i]*60000}));
const sailing = { islands:[{port:home,areaId:7},{port:away,areaId:8}],
  ships:[{id:"a",guid:1,type:"Schooner"}], visits:new Map([[1,visits]]),
  routes:[{id:1,ships:["a"],stops:[{area:7},{area:8}]}] };
readPassages({...sailing,ships:[...sailing.ships,{id:"b",guid:1}],routes:[{...sailing.routes[0],ships:["a","b"]}]});
readPassages({...sailing,routes:[{...sailing.routes[0],stops:[{area:7},{area:9},{area:8}]}]});
assert.equal(home.passages.length,0);
readPassages(sailing);
assert.equal(home.passages[0].minutes,2);
assert.equal(away.passages[0].minutes,3);
assert.deepEqual(lapHint([home,away,far],home,far,"Schooner"),{minutes:10,observed:false});
assert.equal(lapHint([home,away,far],home,far,"Clipper"),undefined);
console.log("Trading posts, ordered port calls, skipped stops, shared ships and collection distance verified");
assert.deepEqual(d.islands, ["Port", "Away", "Empty"]);
assert.deepEqual(d.islandChecks.Port, [
  { t: "Fishery", done: true, n: 2, off: true },
  { t: "My note", done: true },
  { t: "Sawmill", done: true, n: 1 },
]);
assert.deepEqual(d.islandChecks.Away, [{ t: "Mill", done: true }]);
assert.deepEqual(d.quests.map((q) => q.t).sort(), [
  "Away: reach 50 Farmers",
  "Port: finished",
  "Port: visit harbour",
]);
assert.ok(!d.quests.find((q) => q.t.includes("visit")).w);
await drop(fixture());
await apply();
assert.deepEqual(tracker.data, d);

// Guided sync uses the live supply picture, including the two paused
// fisheries. Repeating the same snapshot must keep task IDs and order.
async function sync(pop) {
  await drop(fixture(pop));
  await apply("Sync and plan");
}
await sync(80);
const guided = tracker.data;
const open = () => tracker.data.quests.filter(q => !q.done).map(q => q.t);
assert.ok(open().includes("Port: build 1× Fishery"), open().join(" / "));
assert.ok(open().includes("Port: reach 100 Farmers"));
assert.ok(open().includes("Empty: reach 50 Farmers"));
assert.ok(open().includes("Port: visit harbour"));
assert.ok(open().includes("Away: reach 50 Farmers"));
await sync(80);
assert.deepEqual(tracker.data, guided);
// Select Port while Away and Empty have settlement milestones.
await act(async()=>focus.change(focus.groups.find(g=>g.group==="Islands").options.find(o=>o.label==="Port").value));
const action = () => document.querySelector('[aria-label="Next step"]');
assert.match(action().textContent, /Build 1 Fishery/);
assert.match(action().textContent, /Fish for Farmers/);
const choose = async label => {
  const button = [...action().querySelectorAll("button")].find(b => b.textContent === label);
  assert.ok(button, action().textContent);
  await act(async () => button.click());
};
await choose("Something else");
assert.doesNotMatch(action().textContent, /Build 1 Fishery/);
assert.deepEqual(tracker.data, guided);
await act(async () => tracker.setIslandSetup("Empty", { sleep: true }));
await sync(30);
assert.ok(!open().includes("Port: build 1× Fishery"));
assert.ok(open().includes("Port: reach 50 Farmers"));
assert.ok(!open().some(t => t.startsWith("Empty:")));
assert.equal(tracker.data.islandSetups.Empty.sleep, true);

await drop(fixture(30, true));
assert.match(document.body.textContent, /1 ship · 2 staffed routes · 2 equipped items/);
assert.match(document.body.textContent, /Port → Empty → NPC/);
assert.equal(tracker.data.ships.length, 0);
await apply("Sync and plan");
const first = tracker.data;
assert.equal(first.ships.length, 1);
assert.equal(first.ships[0].name, "Swift");
assert.equal(first.ships[0].from, "Port");
assert.equal(first.ships[0].to, "Empty");
assert.deepEqual(first.ships[0].items, ["Great White Flag"]);
assert.deepEqual(first.ships[0].cargo, ["Windows"]);
assert.equal(first.islandLinks.length, 1);
assert.equal(first.islandLinks[0].good, "Bricks");
assert.equal(first.islandLinks[0].a7sVia.carrier, "Charter");
const { routeBoard } = require("./build/lib/routes");
const board = routeBoard({ links: first.islandLinks, ships: first.ships, islands: first.islands,
  ledgers: settledLedgers(first, "anno1800"), tradeJob: "Trade route" });
assert.equal(board.legs.length, 1);
const { lapEstimate, deliveries, measureTrade } = require("./build/lib/tradeHistory");
const sample = first.ships[0].observed;
assert.equal(board.legs[0].ships[0].rt, 5);
assert.equal(board.legs[0].ships[0].measured, true);
assert.equal(lapEstimate(sample).min, 4);
assert.equal(lapEstimate(sample).max, 6);
assert.equal(lapEstimate(first.islandLinks[0].a7sVia.observed).mean, 7);
assert.deepEqual(deliveries(sample), [{ port: "Empty", good: "Windows", tons: 50, minutes: 10 }]);
const { renderToStaticMarkup } = require("react-dom/server");
const { TradeReadings } = require("./build/components/TradeReadings");
assert.match(renderToStaticMarkup(React.createElement(TradeReadings, { sample })), /5 t\/min delivered/);
assert.ok(!board.legs[0].notes.some(n => n.kind === "no-ship"));
assert.deepEqual(board.legs[0].goods.find(g => g.good === "Bricks").ships, ["Charter"]);
assert.deepEqual(first.islandItems.Empty.tu, ["Baker"]);
const restored = parseSaveExport(JSON.parse(JSON.stringify(makeSaveExport("anno1800", "Port", first)))).data;
assert.deepEqual(restored.ships, first.ships);
assert.deepEqual(restored.islandLinks, first.islandLinks);
assert.deepEqual(restored.islandItems, first.islandItems);
// A return cargo crosses the end of the loop. One ship must not become
// two rows, and a new island match applies to both directions.
const { mergeFleet } = require("./build/lib/a7sFleet");
const loop = await parser.readA7sSnapshot(fixture(30, true));
assert.equal(loop.seed, 15);
assert.equal(loop.tick, 10000);
const names = loop.islands.map(source => ({ source, target: source.name }));
const newer = { ...loop, tick: 12000, visits: new Map([[1, [12, 20].map(m => ({
  time: m * 60000, hull: 100441, area: 8, delivered: { Windows: 30 },
}))]]) };
const learn = (snapshot, prev) => measureTrade(snapshot, names, snapshot.routes[0], loop.ships[0].id, prev);
const learned = learn(newer, sample);
assert.equal(lapEstimate(learned).total, 3);
assert.equal(lapEstimate(learned).mean, 6);
assert.equal(deliveries(learned)[0].tons, 80);
assert.deepEqual(learn(newer, learned), learned);
assert.deepEqual(learn(loop, learned), sample);
assert.equal(lapEstimate(learn({ ...newer, seed: 17 }, sample)).total, 1);
const twins = { ...loop, ships: [...loop.ships, { ...loop.ships[0], id: "twin" }],
  routes: [{ ...loop.routes[0], ships: [loop.ships[0].id, "twin"] }] };
const combined = learn(twins);
assert.equal(combined.shared, true);
assert.equal(lapEstimate(combined), undefined);
assert.deepEqual(deliveries(combined), deliveries(sample));
loop.routes[0].stops[1].load.push("Fish");
loop.routes[0].stops[0].unload.push("Fish");
const matched = loop.islands.map((source, i) => ({ source, target: i ? "Bay" : "Port" }));
const extra = mergeFleet(first, matched, loop);
assert.equal(extra.ships.length, 1);
assert.equal(extra.ships[0].from, "Bay");
assert.equal(extra.ships[0].to, "Port");
assert.deepEqual(extra.ships[0].cargo, ["Fish"]);
assert.ok(extra.islandLinks.some(l => l.from === "Port" && l.to === "Bay" && l.good === "Windows"));
assert.ok(extra.islandLinks.every(l => l.to !== "NPC"));
const cleared = mergeFleet(extra, matched, { ...loop, routes: [] });
assert.equal(cleared.ships[0].from, undefined);
assert.equal(cleared.islandLinks.length, 0);
assert.equal(mergeFleet(cleared, matched, { ...loop, ships: [], routes: [], roster: new Set() }).ships.length, 0);
await drop(fixture(30, true));
await apply("Sync and plan");
assert.deepEqual(tracker.data, first);
await act(async () => tracker.setShip(0, { rt: 6 }));
await drop(fixture(30, true, true));
await apply("Sync and plan");
assert.equal(tracker.data.ships.length, 1);
assert.equal(tracker.data.ships[0].name, "Heron");
assert.equal(tracker.data.ships[0].rt, 6);
assert.equal(tracker.data.islandItems.Empty.tu, undefined);
assert.equal(tracker.data.islandSetups.Empty.sleep, true);

if (process.argv[2]) {
  const file = new File([readFileSync(process.argv[2])], "test.a7s");
  const snapshot = await parser.readA7sSnapshot(file);
  const rows = snapshot.islands;
  console.log(
    rows.length,
    "islands",
    rows.reduce((s, r) => s + Object.values(r.pop).reduce((a, b) => a + b, 0), 0),
    "residents",
  );
  await act(async () => tracker.addSave("Private test"));
  await drop(file);
  await apply("Sync and plan");
  const actual = tracker.data;
  const mapped = rows.filter(i=>i.port);
  for (const i of mapped) assert.deepEqual(actual.islandSetups[i.name].port,i.port);
  console.log(mapped.filter(i=>i.port.island).length, "seed island matches");
  assert.deepEqual(matchIslands(actual,mapped.map(i=>({...i,name:"New "+i.areaId}))).map(m=>m.target),
    mapped.map(i=>i.name));
  console.log(mapped.length, "mapped ports", mapped.reduce((n,i)=>n+i.port.passages.length,0),"directional observations");
  console.log(actual.ships.length, "ships", snapshot.routes.length, "routes", actual.islandLinks.length, "links");
  assert.equal(actual.ships.length, snapshot.ships.length);
  console.log(actual.ships.filter(s => lapEstimate(s.observed)).length, "owned ships timed",
    actual.islandLinks.filter(l => lapEstimate(l.a7sVia?.observed)).length, "timed links");
  await drop(file);
  await apply("Sync and plan");
  assert.deepEqual(tracker.data, actual);
  for (const row of rows) assert.deepEqual(tracker.data.islandPop[row.name], row.pop);
}
// A brand-new playthrough goes from landfall to the first supply gap
// without any manual quest or calculator input.
await act(async () => tracker.addSave("Landfall"));
await act(async () => tracker.addIsland("Home", undefined, "ow"));
assert.match(action().textContent, /reach 50 Farmers/i);
await choose("Mark milestone reached");
assert.equal(tracker.data.islandPop.Home.farmers, 50);
assert.match(action().textContent, /Build 1 Fishery/);
await choose("Mark as built");
assert.ok(tracker.data.islandChecks.Home.some(c => c.t === "Fishery" && c.done));
assert.match(action().textContent, /reach 100 Farmers/i);
await act(async () => root.unmount());
dom.window.close();
console.log("A7S import checks passed");
