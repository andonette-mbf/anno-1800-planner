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
const { AppProviders, useCompanion } = require("./build/lib/store");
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
let tracker;
function Render() {
  tracker = useCompanion();
  return React.createElement(Overview, {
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
function fixture(pop = 30) {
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
  const info = (name, owner) => [
    "entry",
    ["CityName", Buffer.from(name, "utf16le")],
    ["Owner", ["id", owner]],
  ];
  const fish = ["entry", ["guid", 1010278]];
  const session = db([
    "GameSessionManager",
    [
      "AreaManagers",
      area(
        7,
        fish,
        fish,
        ["entry", ["guid", 100451]],
        ["entry", ["guid", 1010278], ["StateBits", 1]],
        ["entry", ["guid", 1010343], ["Residence7", ["ResidentCount", pop]]],
      ),
      area(8),
      area(9, fish),
    ],
    ["AreaInfo", ["key", 7], info("PORT", 0), ["key", 8], info("Empty", 0), ["key", 9], info("NPC", 22)],
  ]);
  const data = db([
    "MetaGameManager",
    ["GameSessions", ["key", 180023], ["entry", ["SessionData", ["BinaryData", session]]]],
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
await drop(fixture());
assert.equal(tracker.data.islandPop.Port.farmers, 10);
await apply();
const d = tracker.data;
assert.deepEqual(d.islandPop.Port, { farmers: 30 });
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
const action = () => document.querySelector('[aria-label="Next step"]');
assert.match(action().textContent, /Build 1× Fishery/);
assert.match(action().textContent, /Residents need Fish/);
const choose = async label => {
  const button = [...action().querySelectorAll("button")].find(b => b.textContent === label);
  assert.ok(button, action().textContent);
  await act(async () => button.click());
};
await choose("Something else");
assert.doesNotMatch(action().textContent, /Build 1× Fishery/);
assert.deepEqual(tracker.data, guided);
await act(async () => tracker.setIslandSetup("Empty", { sleep: true }));
await sync(30);
assert.ok(!open().includes("Port: build 1× Fishery"));
assert.ok(open().includes("Port: reach 50 Farmers"));
assert.ok(!open().some(t => t.startsWith("Empty:")));
assert.equal(tracker.data.islandSetups.Empty.sleep, true);

if (process.argv[2]) {
  const file = new File([readFileSync(process.argv[2])], "test.a7s");
  const rows = await parser.readA7s(file);
  console.log(
    rows.length,
    "islands",
    rows.reduce((s, r) => s + Object.values(r.pop).reduce((a, b) => a + b, 0), 0),
    "residents",
  );
  await drop(file);
  await apply();
  for (const row of rows) assert.deepEqual(tracker.data.islandPop[row.name], row.pop);
}
// A brand-new playthrough goes from landfall to the first supply gap
// without any manual quest or calculator input.
await act(async () => tracker.addSave("Landfall"));
await act(async () => tracker.addIsland("Home", undefined, "ow"));
assert.match(action().textContent, /Reach 50 Farmers/);
await choose("Update residents");
assert.equal(tracker.data.islandPop.Home.farmers, 50);
assert.match(action().textContent, /Build 1× Fishery/);
await choose("Mark as built");
assert.ok(tracker.data.islandChecks.Home.some(c => c.t === "Fishery" && c.done));
assert.match(action().textContent, /Reach 100 Farmers/);
await act(async () => root.unmount());
dom.window.close();
console.log("A7S import checks passed");
