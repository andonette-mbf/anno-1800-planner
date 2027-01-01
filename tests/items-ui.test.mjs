// M11b socket panels: renders the real ItemsBlock inside the real store in
// jsdom and sockets a specialist the way a player would.
//
// items.test.cjs proves the pack and the lookups. This adds the wiring: a
// typed add reaches the store and the island's own localStorage key, free
// text the pack doesn't know is kept rather than refused, taking an item out
// works, and a game with no item list renders nothing at all. The ship side
// is driven through the store API (setShip carries `items` untouched — no
// comma-splitting, unlike cargo), since the fleet UI reuses the same chips.
import { execSync } from "node:child_process";
import { JSDOM } from "jsdom";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const out = path.join(here, "build");

execSync("npx tsc -p tests/tsconfig.items.json", { cwd: root, stdio: "inherit" });

const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  return resolve.call(this, req.startsWith("@/") ? path.join(out, req.slice(2)) : req, ...rest);
};

const dom = new JSDOM("<!doctype html><div id=root></div>", { url: "https://x.test/" });
global.IS_REACT_ACT_ENVIRONMENT = true;
global.window = dom.window;
global.document = dom.window.document;
Object.defineProperty(global, "navigator", {
  value: dom.window.navigator,
  configurable: true,
});
global.localStorage = dom.window.localStorage;
(await import("./radix-env.mjs")).radixEnv(dom);
dom.window.fetch = () => Promise.reject(new Error("no server"));
global.fetch = dom.window.fetch;
// Empty asks first.

// A Trade Union built on Ditchwater; the Town Hall only planned.
localStorage.setItem("anno_islands", JSON.stringify(["Ditchwater"]));
localStorage.setItem(
  "anno_island_checks",
  JSON.stringify({
    Ditchwater: [
      { t: "Trade Union", done: true },
      { t: "Town Hall", done: false },
    ],
  })
);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { offered } = (await import("./radix-env.mjs")).suggestTools(dom, act);
const S = await import(path.join(out, "lib/store.js"));
const I = await import(path.join(out, "lib/items.js"));
const IB = await import(path.join(out, "components/ItemsBlock.js"));
const ItemsBlock = IB.default?.default ?? IB.default;
const PB = await import(path.join(out, "components/PatronBlock.js"));
const PatronBlock = PB.default?.default ?? PB.default;

const ITEMS = [
  { t: "Trade Union", done: true },
  { t: "Town Hall", done: false },
];

let api = null;
function Probe() {
  api = S.useCompanion();
  return null;
}

let game = "anno1800";
let items = ITEMS;
function App() {
  return React.createElement(
    S.AppProviders,
    null,
    React.createElement(Probe),
    // The patron row rides above the sockets on the island card (M11c); for
    // 1800 patronsFor is null and it must render nothing.
    React.createElement(PatronBlock, { island: "Ditchwater", game }),
    React.createElement(ItemsBlock, {
      island: "Ditchwater",
      items,
      game,
      domId: "isle-ditchwater",
    })
  );
}

const r = createRoot(document.getElementById("root"));
await act(async () => {
  r.render(React.createElement(App));
});

const results = [];
const check = (name, cond, detail = "") => results.push({ name, ok: !!cond, detail });
const $ = (sel) => document.querySelectorAll(sel);
const text = () => document.getElementById("root").textContent || "";
const click = async (el) => {
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
};
const valueSetter = Object.getOwnPropertyDescriptor(
  dom.window.HTMLInputElement.prototype,
  "value"
).set;
const type = async (el, v) => {
  await act(async () => {
    valueSetter.call(el, v);
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
};
const enter = async (el) => {
  await act(async () => {
    el.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    );
  });
};

// --- only BUILT sockets show up ------------------------------------------
check("the built Trade Union renders", text().includes("Trade Union"));
check("the unbuilt Town Hall does not", !text().includes("Town Hall"));
check("one socket panel", $(".itsock").length === 1, String($(".itsock").length));
check("it starts empty", text().includes("nothing socketed"));

// --- the list offers the pack ----------------------------------------------
// The box draws 60 rows at most, so the proof is by asking: any item in the
// pack is found by its name, and by what it DOES (the effect rides as the
// row's hint, as it did as the datalist option's text).
const tu = I.ITEM_SOCKETS.find((s) => s.id === "tu");
const tuBox = () => document.getElementById("isle-ditchwater-it-tu");
{
  const last = tu.items[tu.items.length - 1];
  check(
    "the list reaches the whole Trade Union pack, first item to last",
    // A letter short: a row that only repeats the box back is left out.
    (await offered(tuBox(), tu.items[0].n.slice(0, -1))).includes(tu.items[0].n) &&
      (await offered(tuBox(), last.n.slice(0, -1))).includes(last.n),
    `${tu.items[0].n} / ${last.n}`
  );
  check("an empty box offers a first screenful, not all 445", (await offered(tuBox(), "")).length === 60);
  // Build 166: best first. The Trade Union pack has 44 Legendary items, so
  // the first screenful of 60 is those 44, A–Z, and then Epic.
  {
    const first = await offered(tuBox(), "");
    const lvl = (n) => tu.items.find((i) => i.n === n)?.r;
    const top = first.slice(0, 44);
    check("the picker lists the top level first", top.every((n) => lvl(n) === "Legendary") && first.slice(44).every((n) => lvl(n) === "Epic"), first.map(lvl).join(","));
    check("…A–Z within a level", top.join("|") === [...top].sort((a, b) => a.localeCompare(b)).join("|"));
  }
  const burner = tu.items.find((i) => i.n === "Burner");
  check(
    "typing what an item does finds it",
    (await offered(tuBox(), burner.fx.slice(0, 18))).includes("Burner"),
    burner.fx
  );
}

// --- socketing a specialist ----------------------------------------------
const input = $(".itsock input")[0];
await type(input, "Burner");
await enter(input);
check(
  "Enter sockets the item into the store",
  (api.data.islandItems?.Ditchwater?.tu || []).includes("Burner"),
  JSON.stringify(api.data.islandItems)
);
check("the input clears", input.value === "");
check(
  "the chip shows with its rarity tint",
  [...$(".itsock .cuitem")].some(
    (c) => c.textContent.includes("Burner") && c.classList.contains("rarCommon")
  )
);
check(
  "the chip's hover says what it does",
  ([...$(".itsock .cuitem")].find((c) => c.textContent.includes("Burner"))?.title || "").includes(
    "Productivity: +10%"
  )
);
check(
  "it persists under the island-items key",
  (localStorage.getItem("anno_island_items") || "").includes("Burner"),
  String(localStorage.getItem("anno_island_items"))
);
check(
  "the list stops offering what's socketed",
  !(await offered(tuBox(), "Burne")).includes("Burner")
);

// --- free text the pack doesn't know -------------------------------------
await type(input, "Epona of Nemetona");
await enter(input);
const freeChip = [...$(".itsock .cuitem")].find((c) =>
  c.textContent.includes("Epona of Nemetona")
);
check(
  "an unknown name is kept, untinted",
  !!freeChip && ![...freeChip.classList].some((c) => c.startsWith("rar")),
  freeChip ? [...freeChip.classList].join(" ") : "no chip"
);

// --- taking one out -------------------------------------------------------
await click(freeChip);
check(
  "tapping a chip unsockets it",
  !(api.data.islandItems?.Ditchwater?.tu || []).includes("Epona of Nemetona"),
  JSON.stringify(api.data.islandItems)
);

// --- emptying -------------------------------------------------------------
await click([...$(".ithd .linkbtn")][0]);
await click(document.querySelector('[role="dialog"] form button[type="submit"]'));
check(
  "Empty clears the socket and drops the key",
  !api.data.islandItems?.Ditchwater && text().includes("nothing socketed"),
  JSON.stringify(api.data.islandItems)
);

// --- ship items ride the ship, uncut --------------------------------------
{
  await act(async () => api.addShip("Bianca", "Clipper"));
  // A name with a comma must NOT shear in two the way cargo text does.
  await act(async () =>
    api.setShip(0, { items: ["Handler", "Angela “Meg” Iannucci, Passionate Ornithologist"] })
  );
  const ship = api.data.ships[0];
  check(
    "setShip carries items as a list, commas intact",
    (ship.items || []).length === 2 &&
      ship.items[1] === "Angela “Meg” Iannucci, Passionate Ornithologist",
    JSON.stringify(ship.items)
  );
  check(
    "ship items persist in the fleet key",
    (localStorage.getItem("anno_ships") || "").includes("Handler"),
    String(localStorage.getItem("anno_ships"))
  );
  await act(async () => api.setShip(0, { items: [] }));
  check("emptying the slots drops the field", !("items" in api.data.ships[0]));
}

// --- no patron row in 1800 -------------------------------------------------
check("1800 renders no patron block", $(".patronblk").length === 0);

// --- 117 gates on ITS buildings (M11c) -------------------------------------
// A ticked Trade Union means nothing there; a ticked Villa opens the shared
// specialist list. The store swaps to the 117 save too, so placements land in
// the game's own keys the way they would through the real app.
await act(async () => api.setIslandItem("Ditchwater", "tu", "Burner", true));
game = "anno117";
await act(async () => api.setGame("anno117"));
await act(async () => {
  r.render(React.createElement(App));
});
check("a Trade Union opens no 117 socket", $(".itsock").length === 0, text().slice(0, 80));
check("the patron row renders on 117", $(".patronblk").length === 1);

items = [{ t: "Villa", done: true }];
await act(async () => {
  r.render(React.createElement(App));
});
check("a ticked Villa opens its panel", text().includes("Villa") && $(".itsock").length === 1);
{
  const opts = await offered(document.getElementById("isle-ditchwater-it-villa"), "Elephant");
  check("the list offers the 117 pack", opts.includes("Elephant Handler"), opts.join(" | "));
}
{
  const input = $(".itsock input")[0];
  await type(input, "Elephant Handler");
  await enter(input);
  check(
    "socketing a 117 specialist reaches the 117 save's key",
    (localStorage.getItem("anno117_island_items") || "").includes("Elephant Handler"),
    String(localStorage.getItem("anno117_island_items"))
  );
}

// --- picking a patron ------------------------------------------------------
{
  // The picker is the shared Dropdown (build 140): open it, click the deity.
  const pickPatron = async (name) => {
    const click = (el) =>
      act(async () => {
        el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
      });
    await click($(".patronblk .ddbtn")[0]);
    const opt = [...$(".ddpop .ddopt")].find((el) => el.textContent.trim().startsWith(name));
    if (!opt) throw new Error(`no patron option "${name}"`);
    await click(opt);
  };
  await pickPatron("Mars");
  check(
    "the pick lands under the patron pseudo-socket",
    (api.data.islandItems?.Ditchwater?.patron || []).join() === "Mars",
    JSON.stringify(api.data.islandItems)
  );
  check("the devotion ceiling shows", text().includes("+150% productivity"), text().slice(0, 200));
  // Re-picking replaces — one deity per island, never a list.
  await pickPatron("Ceres");
  check(
    "re-picking replaces rather than appends",
    (api.data.islandItems?.Ditchwater?.patron || []).join() === "Ceres",
    JSON.stringify(api.data.islandItems?.Ditchwater)
  );
  check("the wonder line shows", text().includes("Vervactor's Plough"), text().slice(0, 300));
}

// --- and 1800's placements survived the trip -------------------------------
game = "anno1800";
items = ITEMS;
await act(async () => api.setGame("anno1800"));
await act(async () => {
  r.render(React.createElement(App));
});
check(
  "1800's placements are untouched by the 117 visit",
  (api.data.islandItems?.Ditchwater?.tu || []).includes("Burner"),
  JSON.stringify(api.data.islandItems)
);
check(
  "the 117 placements stayed in the 117 keys",
  !(localStorage.getItem("anno_island_items") || "").includes("Elephant Handler"),
  String(localStorage.getItem("anno_island_items"))
);

// --- build 143: suggestions -------------------------------------------------
// Every expectation is derived from the pack rows named in the comment.
{
  const tu = I.itemsFor("anno1800").find((x) => x.id === "tu");
  const burner = tu.items.find((i) => i.n === "Burner"); // Charcoal Kiln · Productivity: +10%
  check("worth: +10% productivity is 1", I.itemWorth(burner.fx) === 1, burner.fx);
  check("worth: a consumable is never worth a slot", I.itemWorth("When activated · Destroyed after use") === 0);
  check("worth: a saving counts", I.itemWorth("Maintenance Cost: -30%") === 1);
  check("worth: a price does not", I.itemWorth("+75% workforce upkeep") === 0.5);
  check("nothing built, nothing suggested", I.suggestItems(tu, [], []).length === 0);

  const kilns = [{ name: "Charcoal Kiln", n: 3, kind: "prod" }];
  const got = I.suggestItems(tu, kilns, []);
  // One kind of building is one set of hits, and a set gets two rows at most —
  // otherwise the kiln's rarity ladder would be the whole list.
  check("one building type yields two rows at most", got.length === 2, String(got.length));
  const mixed = ["Charcoal Kiln", "Sawmill", "Steelworks", "Pig Farm", "Bakery"].map((name) => ({
    name,
    n: 1,
    kind: "prod",
  }));
  check("a mixed island is capped at five", I.suggestItems(tu, mixed, []).length === 5);
  check(
    "every suggestion touches something built here",
    got.every((g) => g.touched >= 3 && g.hits.some((h) => h.name === "Charcoal Kiln")),
    JSON.stringify(got.map((g) => [g.item.n, g.touched]))
  );
  check(
    "best first",
    got.every((g, i) => !i || got[i - 1].score >= g.score),
    got.map((g) => g.score).join()
  );
  check(
    "no consumables offered",
    got.every((g) => !/destroyed after use/i.test(g.item.fx || ""))
  );
  check("the count reads in the reason", got[0].why.includes("3× Charcoal Kiln"), got[0].why);
  const first = got[0].item.n;
  check(
    "a socketed item is not suggested again",
    !I.suggestItems(tu, kilns, [first.toUpperCase()]).some((g) => g.item.n === first)
  );
  // "Pig Farm (silo)" is the ledger's name for a Pig Farm; the item card says Pig Farm.
  check(
    "a suffixed ledger name still matches",
    I.suggestItems(tu, [{ name: "Pig Farm (silo)", n: 1, kind: "prod" }], []).some((g) =>
      g.hits.some((h) => h.name === "Pig Farm")
    )
  );
  // A Pub is not a production building: only items naming it may match, and
  // none of the Trade Union's 37 "All Production Buildings" items do.
  check(
    "class targets only reach flagged producers",
    I.suggestItems(tu, [{ name: "Pub", n: 1 }], []).every((g) => !/All Production Buildings/.test(g.item.tgt))
  );

  // --- build 144: building groups ---------------------------------------
  const P = (name, n = 1) => ({ name, n, kind: "prod" });
  const names = (have, placed = [], region = "") =>
    I.suggestItems(tu, have, placed, 999, region, 999).map((g) => g.item.n);
  // Furrow Plough's whole target line is "Crop Farms". The pack spells the
  // group out on other cards: "All Old World Crop Farms, …, Grain Farm, …".
  check("a bare group reaches its members (Crop Farms → Grain Farm)", names([P("Grain Farm")]).includes("Superphosphate Fertiliser"), names([P("Grain Farm")]).join());
  check("…in the New World too (Corn Farm)", names([P("Corn Farm")]).includes("Superphosphate Fertiliser"));
  // The wiki's Crop Farm category is Old + New World only.
  check("…but not Enbesa's crops", !names([P("Teff Farm")]).includes("Superphosphate Fertiliser"));
  check("…and not a building outside the group", !names([P("Sawmill")]).includes("Superphosphate Fertiliser"));
  // "All Orchards" is a family prefix in the inventory: "Orchard: Jam".
  const orchard = tu.items.find((i) => i.tgt.split(", ").includes("All Orchards"));
  check("a family group reaches its prefix (All Orchards → Orchard: Jam)", names([P("Orchard: Jam")]).includes(orchard.n), orchard.n);
  // The card says Bootmakers, the inventory Bootmaker's.
  const boots = tu.items.find((i) => i.tgt.split(", ").includes("Bootmakers") && !/^All /.test(i.tgt));
  check("spelling variants meet (Bootmakers = Bootmaker's)", names([P("Bootmaker's")]).includes(boots.n), boots.n);
  // "All Arctic Production Buildings" needs the island's region.
  const al = I.itemsFor("anno1800").find((x) => x.id === "al");
  const arctic = al.items.find((i) => i.tgt === "All Arctic Production Buildings");
  const alNames = (region) => I.suggestItems(al, [P("Parka Factory")], [], 999, region, 999).map((g) => g.item.n);
  check("a region-wide group matches on that region", alNames("ar").includes(arctic.n), arctic.n);
  check("…and nowhere else", !alNames("ow").includes(arctic.n) && !alNames("").includes(arctic.n));
  // No pack says what a Skyscraper or a "Harbour Building" is.
  const th = I.itemsFor("anno1800").find((x) => x.id === "th");
  check(
    "an unexplained group still matches nothing",
    !I.suggestItems(th, [{ name: "Investor Residence", n: 1, kind: "res" }], [], 999, "ow", 999).some((g) => g.item.tgt === "All Skyscrapers")
  );

  // The panel: three kilns ticked beside the Trade Union.
  items = [...ITEMS, { t: "Charcoal Kiln", done: true, n: 3 }];
  await act(async () => {
    r.render(React.createElement(App));
  });
  const chips = () => [...$(".itsug .chip")];
  check("the panel offers suggestions", chips().length > 0, text().slice(0, 200));
  check(
    "…and never one already socketed",
    !chips().some((c) => c.textContent.includes("＋ Burner ·")),
    chips().map((c) => c.textContent).join(" / ")
  );
  const pick = chips()[0];
  const name = pick.textContent.replace(/^＋\s*/, "").split(" · ")[0].trim();
  await click(pick);
  check(
    "pressing one sockets it",
    (api.data.islandItems?.Ditchwater?.tu || []).includes(name),
    name + " vs " + JSON.stringify(api.data.islandItems?.Ditchwater?.tu)
  );
  check(
    "…and it leaves the suggestions",
    !chips().some((c) => c.textContent.startsWith("＋ " + name + " ·"))
  );
  // A planned (unticked) line is not built — nothing to boost.
  items = [...ITEMS, { t: "Charcoal Kiln", done: false, n: 3 }];
  await act(async () => {
    r.render(React.createElement(App));
  });
  check("an unticked building earns no suggestions", chips().length === 0, String(chips().length));
  items = ITEMS;
  await act(async () => {
    r.render(React.createElement(App));
  });
}

let bad = 0;
for (const t of results) {
  console.log(`${t.ok ? "ok  " : "FAIL"} - ${t.name}${t.ok || !t.detail ? "" : ` (${t.detail})`}`);
  if (!t.ok) bad++;
}
if (bad) {
  console.error(`\n${bad} check(s) failed`);
  process.exit(1);
}
console.log("\nITEM SOCKETS UI VERIFIED");
