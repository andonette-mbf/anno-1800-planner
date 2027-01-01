// Folding island blocks away (build 72): renders the real Tracker in jsdom with
// two settled islands and folds one.
//
// A settled island's block is a screenful — inventory, ledger, plan check,
// collection panel — and with several islands you scroll past all of them to
// reach the one you want. What this checks is that folding actually removes the
// body (rather than hiding it behind CSS the ledger still renders into), that
// the header keeps the two things worth seeing folded up — the built count and
// whether it is short of anything — and that the choice survives a reload.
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

// Two islands. Crown Falls runs a Bakery with no flour behind it, so its ledger
// is short — the state the folded header has to keep advertising.
localStorage.setItem("anno_islands", JSON.stringify(["Crown Falls", "Ditchwater"]));
localStorage.setItem(
  "anno_island_checks",
  JSON.stringify({
    "Crown Falls": [
      { t: "Bakery", done: true, n: 2 },
      { t: "Sawmill", done: true },
    ],
    // Ditchwater keeps the zoo, so the collections roll-up (build 91) has an
    // island to point at that isn't the one being folded for the ledger checks.
    Ditchwater: [
      { t: "Lumberjack's Hut", done: true, n: 3 },
      { t: "Zoo", done: true },
    ],
  })
);
// Two of the three Arctic Tundra animals in the zoo — enough placed to count,
// one short so the ⚑ flag has something to say.
localStorage.setItem(
  "anno_island_culture",
  JSON.stringify({ Ditchwater: { zoo: ["Arctic Wolf", "Boreal Caribou"] } })
);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const S = await import(path.join(out, "lib/store.js"));
const E = await import(path.join(out, "lib/engine.js"));
const TV = await import(path.join(out, "components/TrackerView.js"));
const TrackerView = TV.TrackerView ?? TV.default?.TrackerView;

const mount = async () => {
  const el = document.getElementById("root");
  const r = createRoot(el);
  await act(async () => {
    r.render(
      React.createElement(
        S.AppProviders,
        null,
        React.createElement(TrackerView, { calcState: E.DEFAULT_STATE, section: "islands" })
      )
    );
  });
  return r;
};

let app = await mount();

const results = [];
const check = (name, cond, detail = "") => results.push({ name, ok: !!cond, detail });
const $ = (sel) => [...document.querySelectorAll(sel)];
const fire = async (el) => {
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
};
const blocks = () => $(".isleblk");
const blockFor = (n) => blocks().find((el) => el.querySelector(".isletog")?.textContent.includes(n));
const bodyOf = (n) => blockFor(n).querySelectorAll(".invtile").length;
// Build 174: the ledger is a strip of tiles, one per good. A tile's whole row
// (makes / uses / net, trade, 👥, bought in) rides its aria-label; the chips
// you can press are in the popover a tile opens (.ledgpop, portalled).
const ledgTiles = (n) => [...(blockFor(n)?.querySelectorAll(".ledgtile") || [])];
const ledgTile = (n, good) =>
  ledgTiles(n).find((b) => (b.getAttribute("aria-label") || "").startsWith(good + ":"));
const ledgText = (n, good) => ledgTile(n, good)?.getAttribute("aria-label") || "";

// --- Cape Trelawney settles as its own island (build 84) ------------------
const addIsleRow = () => document.querySelector("#createIsland .plrow");
const kits = [...addIsleRow().querySelectorAll(".qisle .chip")].map(el => el.textContent.trim());
check(
  "the new-island menu offers Cape Trelawney on its own",
  kits.includes("Cape Trelawney") && kits.includes("Old World"),
  kits.join(" | ")
);
await fire(addIsleRow().querySelector(".qisle .chip"));

check("a multi-island save starts with summaries", $(".isleblk.shut").length === 2);
await fire(document.querySelector(".foldall"));
check("two island blocks", blocks().length === 2, String(blocks().length));
check("Crown Falls lists its buildings", bodyOf("Crown Falls") === 2, String(bodyOf("Crown Falls")));
check("its ledger is on screen", !!blockFor("Crown Falls").querySelector(".iledger"));
check(
  "and it is short of flour",
  blockFor("Crown Falls").querySelector(".iledgfix")?.textContent.includes("Flour"),
  blockFor("Crown Falls").querySelector(".iledgfix")?.textContent
);
check("nothing is folded yet", $(".isleblk.shut").length === 0);

// --- fold Crown Falls -----------------------------------------------------
await fire(blockFor("Crown Falls").querySelector(".isletog"));
check("the block is marked folded", blocks()[0].classList.contains("shut"));
check("its buildings are gone from the DOM", bodyOf("Crown Falls") === 0, String(bodyOf("Crown Falls")));
// Build 99: the ledger is the one thing a fold KEEPS — a collapsed island is
// its header plus the production list, which carries its own ⚠ Short line.
check("its ledger survives the fold", !!blockFor("Crown Falls").querySelector(".iledger"));
check("so is the add-building row", !blockFor("Crown Falls").querySelector(".plrow input"));
check(
  "the built count stays",
  blockFor("Crown Falls").querySelector(".muted")?.textContent === "3 built",
  blockFor("Crown Falls").querySelector(".muted")?.textContent
);
check(
  // Build 171: folded, the island is a summary — the ledger is its one-line
  // head, which now NAMES what is short instead of only counting it.
  "and its one line still says what's short",
  blockFor("Crown Falls").querySelector(".isleshort")?.textContent.includes("Flour") &&
    ledgTiles("Crown Falls").length === 0,
  blockFor("Crown Falls").querySelector(".iledger")?.textContent
);
check(
  "management actions stay behind the island menu",
  !blockFor("Crown Falls").querySelector(".qeye") &&
    ![...blockFor("Crown Falls").querySelectorAll("button")].some((b) => b.textContent.trim() === "✕") &&
    !!blockFor("Crown Falls").querySelector(".islandMore")
);
const pauseCrown = () => blockFor("Crown Falls").querySelector(".islandTools .qsleep");
check("pause is visible outside the menu",pauseCrown()?.getAttribute("aria-label")==="Pause Crown Falls");
await fire(pauseCrown());
check("resume is available while folded",pauseCrown()?.getAttribute("aria-label")==="Resume Crown Falls" &&
  !bodyOf("Crown Falls") && document.querySelector(".islandStrip").textContent.includes("Crown Falls · Paused"));
await fire(pauseCrown());
check("resume restores the active state",pauseCrown()?.getAttribute("aria-label")==="Pause Crown Falls");
await fire(blockFor("Crown Falls").querySelector(".islandMore"));
check("check-in stays in the menu without unfolding the island",
  !!blockFor("Crown Falls").querySelector(".qsleep") && !!blockFor("Crown Falls").querySelector(".qeye") && !bodyOf("Crown Falls"));
await fire(blockFor("Crown Falls").querySelector(".islandMore"));
check(
  "the other island is untouched",
  bodyOf("Ditchwater") === 2 && !blocks()[1].classList.contains("shut"),
  String(bodyOf("Ditchwater"))
);

// --- it is remembered -----------------------------------------------------
check(
  "the fold is saved",
  JSON.parse(localStorage.getItem("anno_isle_shut") || "[]").join() === "Crown Falls",
  String(localStorage.getItem("anno_isle_shut"))
);
await act(async () => app.unmount());
document.getElementById("root").innerHTML = "";
app = await mount();
check(
  "…and survives a reload",
  blockFor("Crown Falls").classList.contains("shut") && bodyOf("Crown Falls") === 0,
  blocks().map((el) => el.className).join(" | ")
);
check("the other island came back open", bodyOf("Ditchwater") === 2);

// --- and unfolds again ----------------------------------------------------
await fire(blockFor("Crown Falls").querySelector(".isletog"));
check(
  "opening it puts everything back",
  bodyOf("Crown Falls") === 2 && !!blockFor("Crown Falls").querySelector(".iledger"),
  String(bodyOf("Crown Falls"))
);
check(
  "and nothing is left in the saved list",
  JSON.parse(localStorage.getItem("anno_isle_shut") || "[]").length === 0,
  String(localStorage.getItem("anno_isle_shut"))
);

// --- collections, without opening anything (build 91 → 101) ----------------
// The full panel moved to the 🏛 Culture tab in build 101; what the island
// block keeps is the score — a link row while open, the same counts on the
// folded header — so "what's on what island" is still answered here. (This
// section originally drove the build-91 top-of-card chip row, which build 101
// moved to the Culture tab's own header.)
const culink = (n) => blockFor(n).querySelector(".culink");
check(
  "the island with the zoo shows its score",
  /2\/133/.test(culink("Ditchwater")?.textContent || ""),
  culink("Ditchwater")?.textContent
);
check(
  "and flags the set that's one animal short",
  culink("Ditchwater")?.querySelector(".cuflag")?.textContent === "⚑1",
  culink("Ditchwater")?.querySelector(".cuflag")?.textContent
);
check(
  "the row points across to the Culture tab",
  (culink("Ditchwater")?.textContent || "").includes("Culture")
);
check("Crown Falls has no zoo, so no link row", !culink("Crown Falls"));

await fire(blockFor("Ditchwater").querySelector(".isletog"));
await fire(blockFor("Ditchwater").querySelector(".islandMore"));
check(
  "folded up, the header still says what's in the zoo",
  blockFor("Ditchwater").querySelector(".isleculture")?.textContent.includes("2/133"),
  blockFor("Ditchwater").querySelector(".isleculture")?.textContent
);
check(
  "…and keeps the ⚑",
  blockFor("Ditchwater").querySelector(".isleculture .cuflag")?.textContent === "⚑1",
  blockFor("Ditchwater").querySelector(".isleculture")?.textContent
);
check("the link row went with the fold", !culink("Ditchwater"));
await fire(blockFor("Ditchwater").querySelector(".isletog"));
check(
  "open again, the link row is back",
  !!culink("Ditchwater") && bodyOf("Ditchwater") === 2,
  blockFor("Ditchwater").className
);

// --- residents on the block (M8) -------------------------------------------
// The 👥 row unfolds into per-tier inputs; a count typed there lands in
// localStorage, feeds the ledger (Crown Falls' bakeries now have eaters), and
// survives folding the island and a reload.
const nativeValue = Object.getOwnPropertyDescriptor(
  dom.window.HTMLInputElement.prototype,
  "value"
).set;
const setValue = async (el, v) => {
  nativeValue.call(el, v);
  await act(async () => {
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
};
const popRow = (n) => blockFor(n).querySelector(".ipop");
const popToggle = (n) => popRow(n).querySelector(".ipoptgl");
check("every island grew a 👥 row", !!popRow("Crown Falls") && !!popRow("Ditchwater"));
check(
  "with nobody home it just offers itself",
  popToggle("Crown Falls").textContent.includes("Resident details"),
  popToggle("Crown Falls").textContent
);
if (popToggle("Crown Falls").getAttribute("aria-expanded") !== "true") await fire(popToggle("Crown Falls"));
const tierInput = (lbl) =>
  [...popRow("Crown Falls").querySelectorAll(".ipoptier")]
    .find((l) => l.textContent.trim().startsWith(lbl))
    ?.querySelector("input");
check(
  "open, it offers tier inputs (untagged island: all of them)",
  !!tierInput("Farmers") && !!tierInput("Workers") && !!tierInput("Jornaleros")
);
await setValue(tierInput("Workers"), "1000");
check(
  "the count is stored",
  JSON.parse(localStorage.getItem("anno_island_pop") || "{}")["Crown Falls"]?.workers === 1000,
  localStorage.getItem("anno_island_pop")
);
check(
  "and read back on the summary line",
  popToggle("Crown Falls").textContent.includes("1000") &&
    popToggle("Crown Falls").textContent.includes("Workers"),
  popToggle("Crown Falls").textContent
);
check(
  "the ledger's Bread row now carries a 👥 chip",
  ledgText("Crown Falls", "Bread").includes("👥"),
  ledgText("Crown Falls", "Bread")
);
// 2 Bakeries make 2 t/min; 1000 workers eat 0.9091 — still a surplus, and the
// workers are also short of fish nothing here catches.
check(
  "…and the residents' other needs turned up as shortfalls",
  blockFor("Crown Falls").querySelector(".iledgfix")?.textContent.includes("Fishery"),
  blockFor("Crown Falls").querySelector(".iledgfix")?.textContent
);
await fire(blockFor("Crown Falls").querySelector(".isletog"));
check("the 👥 row survives the fold, like the ledger", !!popRow("Crown Falls"));
await fire(blockFor("Crown Falls").querySelector(".isletog"));
await act(async () => app.unmount());
document.getElementById("root").innerHTML = "";
app = await mount();
check(
  "…and a reload",
  popToggle("Crown Falls").textContent.includes("1000"),
  popToggle("Crown Falls").textContent
);

// --- suggested trade flows (M9) --------------------------------------------
// Ditchwater's lumberjacks cut 12 t/min of Wood nobody there uses; Crown
// Falls' sawmill eats 4 with no hut behind it — the suggestion carries the
// DEFICIT (4), not the whole surplus. That is the strip's whole job: one
// chip, good + t/min + from → to, and the accept tap records the link — after
// which the ledger routes the wood and the suggestion has nothing to say.
const strip = () => document.querySelector(".trsuggest");
const sugChips = () => [...document.querySelectorAll(".trsuggest .trsug")];
check(
  "the strip offers Ditchwater's wood to Crown Falls",
  sugChips().length === 1 &&
    /Wood 4 · Ditchwater → Crown Falls/.test(sugChips()[0].textContent),
  strip()?.textContent
);
await fire(sugChips()[0]);
check(
  "accepting records the link",
  JSON.parse(localStorage.getItem("anno_island_links") || "[]").some(
    (l) => l.good === "Wood" && l.from === "Ditchwater" && l.to === "Crown Falls"
  ),
  localStorage.getItem("anno_island_links")
);
check("…and the suggestion clears — the ledger routes it now", !strip());
const woodRow = ledgText("Crown Falls", "Wood");
check(
  "Crown Falls' Wood row shows the import",
  /🚢← Ditchwater/.test(woodRow),
  woodRow
);

// --- island fertilities (build 122) ----------------------------------------
// Tag the islands (Crown Falls is on the Cape, Ditchwater in the Old World)
// and reload: each card grows a 🌱 block with the region's whole list, the
// Cape borrowing the Old World's. Ticks land in islandItems under "fert", and
// the strip at the top pools the two islands into one "Old World · Cape
// Trelawney" gap list — silent until the first tick.
await act(async () => app.unmount());
document.getElementById("root").innerHTML = "";
localStorage.setItem(
  "anno_island_regions",
  JSON.stringify({ "Crown Falls": "ct", Ditchwater: "ow" })
);
app = await mount();
const fertBlk = (n) => blockFor(n).querySelector(".fertblk");
const fertChips = (n) => [...fertBlk(n).querySelectorAll(".fertchip")];
const fertChip = (n, label) => fertChips(n).find((c) => c.textContent.trim() === label);
check("every tagged island grew a 🌱 block", !!fertBlk("Crown Falls") && !!fertBlk("Ditchwater"));
check(
  "Cape Trelawney offers the Old World's 7 + 7 (Saltpetre, Zinc among them)",
  fertChips("Crown Falls").length === 14 &&
    !!fertChip("Crown Falls", "Saltpetre") &&
    !!fertChip("Crown Falls", "Zinc"),
  fertChips("Crown Falls").map((c) => c.textContent).join()
);
check("no 🌱 strip before anything is ticked", !document.querySelector(".fertgaps"));
await fire(fertChip("Crown Falls", "Hops"));
await fire(fertChip("Ditchwater", "Potatoes"));
const fertStored = () => JSON.parse(localStorage.getItem("anno_island_items") || "{}");
check(
  "ticks land in islandItems under the 'fert' pseudo-socket",
  fertStored()["Crown Falls"]?.fert?.join() === "Hops" &&
    fertStored().Ditchwater?.fert?.join() === "Potatoes",
  localStorage.getItem("anno_island_items")
);
check("the ticked chip lights", fertChip("Crown Falls", "Hops").classList.contains("on"));
const gaps = () => document.querySelector(".fertgaps");
const gapNames = () => [...gaps().querySelectorAll(".trchip")].map((c) => c.getAttribute("title"));
check(
  "the strips sit in a titled 'Region fertilities' block",
  document.querySelector(".fertsummary .fertsumhd")?.textContent.includes("Region fertilities") &&
    !!document.querySelector(".fertsummary .fertgaps"),
  document.querySelector(".fertsummary")?.textContent.slice(0, 60)
);
check(
  "the 🌱 strip pools the Cape with the Old World",
  /Old World · Cape Trelawney lacks/.test(gaps()?.textContent || ""),
  gaps()?.textContent
);
check(
  "…listing the 12 neither island has — Hops and Potatoes not among them",
  gapNames().length === 12 &&
    !gapNames().includes("Hops") &&
    !gapNames().includes("Potatoes") &&
    gapNames().includes("Saltpetre") &&
    gapNames().includes("Zinc (deposit)"),
  gapNames().join()
);
await fire(fertChip("Crown Falls", "Hops"));
check(
  "unticking takes it back out of the store and the gap list",
  !fertStored()["Crown Falls"]?.fert && gapNames().length === 13,
  localStorage.getItem("anno_island_items") + " / " + gapNames().length
);
await fire(blockFor("Ditchwater").querySelector(".isletog"));
await fire(blockFor("Ditchwater").querySelector(".islandMore"));
check(
  "a folded island menu carries its resources count",
  /Resources 1\/14/.test(blockFor("Ditchwater").textContent),
  blockFor("Ditchwater").textContent.slice(0, 80)
);
await fire(blockFor("Ditchwater").querySelector(".isletog"));
// Tick everything the Cape island lacks: the region's line turns into the
// full-set announcement (build 124) — the point of keeping the list.
for (const c of fertChips("Crown Falls").filter((c) => !c.classList.contains("on"))) await fire(c);
check(
  "with every fertility ticked somewhere, the region reports a full set",
  gaps()?.classList.contains("fertfull") && /✓ Old World · Cape Trelawney/.test(gaps().textContent) && /full set ✓/.test(gaps().textContent) && !gaps().querySelector(".trchip"),
  gaps()?.textContent
);
await fire(fertChip("Crown Falls", "Saltpetre"));
check("…and drops back to 'lacks' when one goes", /lacks:/.test(gaps().textContent) && gapNames().join() === "Saltpetre", gaps().textContent);

// --- build 209: how many of a deposit ---------------------------------------
// Each deposit chip has a number box beside it. Typing a count stores an
// "Iron:3" row under the "deposits" pseudo-socket and ticks the deposit;
// emptying the box forgets the count and leaves the tick. Put back after.
{
  const box = (n, label) => fertBlk(n).querySelector(`input[aria-label="How many ${label} deposits ${n} has"]`);
  const had = fertStored()["Crown Falls"]?.fert?.join();
  check("every deposit has a count box, and only deposits", !!box("Crown Falls", "Iron") && !!box("Crown Falls", "Oil") && !box("Crown Falls", "Hops") && fertChips("Crown Falls").length === 14);
  await setValue(box("Crown Falls", "Iron"), "3");
  check("a typed count is stored and ticks the deposit", fertStored()["Crown Falls"]?.deposits?.join() === "Iron:3" && fertStored()["Crown Falls"].fert.includes("Iron"), localStorage.getItem("anno_island_items"));
  check("…and the block says how many are used", /0 used/.test(box("Crown Falls", "Iron").closest(".depcount").textContent), box("Crown Falls", "Iron").closest(".depcount").textContent);
  await setValue(box("Crown Falls", "Iron"), "2");
  check("changing it leaves one row", fertStored()["Crown Falls"]?.deposits?.join() === "Iron:2", localStorage.getItem("anno_island_items"));
  await setValue(box("Crown Falls", "Iron"), "");
  check("emptying the box forgets the count, not the tick", !fertStored()["Crown Falls"]?.deposits && fertStored()["Crown Falls"].fert.includes("Iron"), localStorage.getItem("anno_island_items"));
  const same = () => [...(fertStored()["Crown Falls"]?.fert || [])].sort().join() === had.split(",").sort().join();
  if (!same()) await fire(fertChip("Crown Falls", "Iron"));
  check("put back as it was", same(), localStorage.getItem("anno_island_items"));
}

// --- the ledger folds on its own (build 123) ---------------------------------
// Independent of the island fold and the checklist tuck: fold the ledger with
// the island open, the rows and ⚠ line go, a one-line count stays; fold the
// island on top and the folded ledger is still what shows; reload keeps it.
const ledgOf = (n) => blockFor(n).querySelector(".iledger");
const ledgRows = (n) => ledgTiles(n).length;
const ledgTog = (n) => ledgOf(n).querySelector(".iledgtog");
check("the ledger title is a toggle", !!ledgTog("Crown Falls") && ledgRows("Crown Falls") > 0);
await fire(ledgTog("Crown Falls"));
check(
  "folding it removes the rows and the ⚠ line",
  ledgOf("Crown Falls").classList.contains("shut") &&
    ledgRows("Crown Falls") === 0 &&
    !ledgOf("Crown Falls").querySelector(".iledgfix"),
  String(ledgRows("Crown Falls"))
);
check(
  "…but the head keeps a row count and the short count",
  /Production · \d+ rows/.test(ledgTog("Crown Falls").textContent) &&
    /\d+ short/.test(ledgOf("Crown Falls").textContent),
  ledgOf("Crown Falls").textContent
);
check(
  "the fold is remembered per game",
  JSON.parse(localStorage.getItem("anno_isle_ledger") || "[]").join() === "Crown Falls",
  localStorage.getItem("anno_isle_ledger")
);
check("Ditchwater's ledger is untouched", !ledgOf("Ditchwater").classList.contains("shut"));
await fire(blockFor("Crown Falls").querySelector(".isletog"));
check(
  "folding the island on top keeps the folded ledger head",
  blockFor("Crown Falls").classList.contains("shut") &&
    !!ledgTog("Crown Falls") &&
    ledgRows("Crown Falls") === 0
);
await fire(blockFor("Crown Falls").querySelector(".isletog"));
await act(async () => app.unmount());
document.getElementById("root").innerHTML = "";
app = await mount();
check("…and a reload", ledgOf("Crown Falls").classList.contains("shut"));
await fire(ledgTog("Crown Falls"));
check(
  "opening it brings the rows and ⚠ line back",
  ledgRows("Crown Falls") > 0 && !!ledgOf("Crown Falls").querySelector(".iledgfix"),
  String(ledgRows("Crown Falls"))
);

// --- switch a building off (build 129) ---------------------------------------
// The ⏸ on a built row pauses the line: it stays in the inventory (still
// built, still 3 built) but leaves the ledger — its output AND its inputs. Press
// ▶ and it's back. Crown Falls' Sawmill: pausing drops Timber (+4); the Wood
// row stays — the trade link still lands Ditchwater's surplus as stock.
const tileOf = (isle, t) =>
  [...blockFor(isle).querySelectorAll(".invtile")].find((b) =>
    (b.getAttribute("aria-label") || "").startsWith(t)
  );
// The open popover's row — it is portalled out of the island card.
const popFor = (t) => {
  const r = document.querySelector(".invpop .questrow");
  return r && r.textContent.includes(t) ? r : null;
};
const shutRow = async () => {
  const d = document.querySelector(".invpop .shipdone");
  if (!d) return;
  await fire(d);
  // Radix hands focus back to the tile on a timer once the popover is gone.
  // Let it land before the next press — a person cannot click that fast, and
  // a late focus move would otherwise read as "focus left the NEXT popover".
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};
const openRow = async (isle, t) => {
  if (popFor(t)) return popFor(t);
  await shutRow();
  await fire(tileOf(isle, t));
  return popFor(t);
};
const ledgNames = (isle) =>
  ledgTiles(isle).map((b) => b.getAttribute("aria-label").split(":")[0]);
if (ledgOf("Crown Falls").classList.contains("shut")) await fire(ledgTog("Crown Falls"));
await openRow("Crown Falls", "Sawmill");
check("the built Sawmill offers Pause", popFor("Sawmill")?.querySelector(".qoff")?.textContent === "Pause");
await fire(popFor("Sawmill").querySelector(".qoff"));
check(
  "pausing marks the tile off and stores the flag",
  tileOf("Crown Falls", "Sawmill").classList.contains("off") &&
    JSON.parse(localStorage.getItem("anno_island_checks"))["Crown Falls"].some(
      (c) => c.t === "Sawmill" && c.off === true
    ),
  localStorage.getItem("anno_island_checks")
);
check(
  "…and the ledger forgets the line — Timber gone, Wood draw stopped",
  !ledgNames("Crown Falls").some((n) => n.includes("Timber")),
  ledgNames("Crown Falls").join()
);
{
  const card = blockFor("Crown Falls");
  const inventory = card.querySelector(".isletuck");
  const ledger = card.querySelector(".productionLedger");
  check("inventory comes before production chains", !!ledger && !!(inventory.compareDocumentPosition(ledger) & 4));
  check("the island omits Look ahead", !card.textContent.includes("Look ahead"));
}
check(
  "the island still counts it as built",
  blockFor("Crown Falls").querySelector(".isletuck > summary").textContent.includes("3 built")
);
await fire(popFor("Sawmill").querySelector(".qoff"));
check(
  "▶ brings it back",
  !tileOf("Crown Falls", "Sawmill").classList.contains("off") &&
    ledgNames("Crown Falls").some((n) => n.includes("Timber")),

  ledgNames("Crown Falls").join()
);
await shutRow();

// --- import where it's short (builds 130–131) --------------------------------
// The "← import Flour…" picker sits on the ⚠ Short line — the place that says
// you're short — as the alternative to the build advice, NOT on the ledger row
// (build 131 moved it after 130 put it there). Picking an island records the
// same {good, from, to} link the export path would.
const flourRow = () => ledgTile("Crown Falls", "Flour");
const flourText = () => ledgText("Crown Falls", "Flour");
const fixLine = () => blockFor("Crown Falls").querySelector(".iledgfix");
// Residents put several goods short, so the line carries one picker per good —
// address the Flour one by its label.
// Build 174: each thing to build is a chip; its picker is in the chip's popover.
const flourChip = () =>
  [...(fixLine()?.querySelectorAll(".buildmore") || [])].find((x) =>
    /^(\d+× Flour Mill|Source Flour)/.test(x.getAttribute("aria-label") || "")
  );
const flourPick = () =>
  [...document.querySelectorAll(".buildpop .trlink")].find((x) =>
    x.textContent.includes("import Flour")
  );
check("the ledger tile itself carries no picker", !flourRow()?.querySelector(".trlink"));
await fire(flourChip());
check("the ⚠ Short line offers ← import Flour…", !!flourPick(), fixLine()?.textContent);
await fire(flourPick());
const impOpt = [...document.querySelectorAll(".ddpop .ddopt")].find((o) =>
  o.textContent.includes("Ditchwater")
);
check("…listing Ditchwater", !!impOpt);
// Build 195: each island in the menu says what it has spare.
check("…and saying what Ditchwater has of it", / — (\S+ spare|makes it, none spare|makes none)$/.test(impOpt.textContent), impOpt.textContent);
check("the popover says what picking does", /Shipped in|only carries what is spare/.test(document.querySelector(".buildimphelp")?.textContent || ""),
  document.querySelector(".buildimphelp")?.textContent);
await fire(impOpt);
check(
  "picking it records the link with this island as the destination",
  JSON.parse(localStorage.getItem("anno_island_links") || "[]").some(
    (l) => l.good === "Flour" && l.from === "Ditchwater" && l.to === "Crown Falls"
  ),
  localStorage.getItem("anno_island_links")
);
check(
  "…and the row now shows the 🚢← chip",
  /🚢← Ditchwater/.test(flourText()),
  flourText()
);

// --- ⚓ bought in (build 132) -------------------------------------------------
// The third answer to a shortfall, beside building and shipping: tick the good
// off as arriving by contract and the row stops counting as short. Ditchwater
// makes no Flour, so the link above moves 0 and Crown Falls is still short of
// it — the state the tickbox is for.
const buyBox = () => document.querySelector(".ledgpop .trbuy [role=checkbox]");
const openFlour = async () => {
  if (!buyBox()) await fire(flourRow());
};
const tick = async (el) => {
  await act(async () => {
    el.click();
  });
};
await openFlour();
check("a short row carries the ⚓ tickbox", !!buyBox(), flourText());
check("…unticked to begin with", buyBox()?.getAttribute("aria-checked") === "false");
await tick(buyBox());
check(
  "ticking records the good against this island",
  (JSON.parse(localStorage.getItem("anno_island_trade") || "{}")["Crown Falls"] || []).includes(
    "Flour"
  ),
  localStorage.getItem("anno_island_trade")
);
check(
  "the ⚠ line stops asking for Flour",
  !fixLine()?.textContent.includes("Flour"),
  fixLine()?.textContent
);
check(
  "…and the row stays, marked bought in",
  !!flourRow() && /bought in/.test(flourText()),
  flourText()
);
check("the other island is unaffected", !!blockFor("Ditchwater"));

await act(async () => app.unmount());
document.getElementById("root").innerHTML = "";
app = await mount();
await openFlour();
check(
  "the tick survives a reload",
  buyBox()?.getAttribute("aria-checked") === "true" && !fixLine()?.textContent.includes("Flour"),
  fixLine()?.textContent
);

await tick(buyBox());
check(
  "unticking asks again",
  fixLine()?.textContent.includes("Flour"),
  fixLine()?.textContent
);
check(
  "…and the island is dropped from storage rather than left empty",
  !("Crown Falls" in JSON.parse(localStorage.getItem("anno_island_trade") || "{}")),
  localStorage.getItem("anno_island_trade")
);

// --- compact inventory rows (build 133) --------------------------------------
// An inventory line was carrying up to seven controls at all times. Now it is
// one line until you ask for the rest, the way a ship row has been since build
// 81 — and what stays out is what you reach for mid-session: the tick, and ⏸.
// Crown Falls' Bakery ×2 can be electrified and can't take a silo; the Sheep
// Farm added below is the other way round, so between them they cover both
// counters.
// --- building tiles (build 173, replacing build 133's compact rows) -----------
// A building is a small tile — picture and count. Pressing it opens a popover
// carrying everything the row used to: the tick, ⏸, modules, −/＋ and ✕.
const btnIn = (row, txt) =>
  [...row.querySelectorAll("button")].find((b) => b.textContent.trim() === txt);
// The count −/＋ are .qmove. The module chip carries its OWN ＋ and it comes
// first in the row, so matching on the character alone reaches the wrong one.
const countUp = (row) => row.querySelector('.qmove[title="One more"]');
const bakeryTile = () => tileOf("Crown Falls", "Bakery");
const bakery = () => popFor("Bakery");

check("a tile carries no controls of its own", !bakeryTile().querySelector(".schip, .qmove, [role=checkbox]"));
check("it names the building for a screen reader", bakeryTile().getAttribute("aria-label") === "Bakery ×2", bakeryTile().getAttribute("aria-label"));
check("and shows the count", bakeryTile().textContent.includes("×2"), bakeryTile().textContent);
check("nothing is open until a tile is pressed", !document.querySelector(".invpop"));

await openRow("Crown Falls", "Bakery");
check("pressing the tile opens its popover", !!bakery(), document.querySelector(".invpop")?.textContent);
check("…with the tick", !!bakery().querySelector("[role=checkbox]"));
check("…the ⏸", !!bakery().querySelector(".qoff"));
check("…the counter for what it can have fitted", !!bakery().querySelector(".schip"), bakery().textContent);
check("…the −/＋ count buttons", bakery().querySelectorAll(".qmove").length === 2);
check("…the remove", !!btnIn(bakery(), "Remove building"));
check("…and a ✓ Done to shut it", !!bakery().querySelector(".shipdone"));
check(
  "nothing fitted, so it says nothing rather than showing empty words",
  !bakery().querySelector(".invmods"),
  bakery().querySelector(".invmods")?.textContent
);

// Ticking works from the popover.
await tick(bakery().querySelector("[role=checkbox]"));
check(
  "unticking works",
  JSON.parse(localStorage.getItem("anno_island_checks"))["Crown Falls"].find(
    (c) => c.t === "Bakery"
  ).done === false
);
check("an unbuilt tile is marked", bakeryTile().classList.contains("todo") && /not built yet/.test(bakeryTile().getAttribute("aria-label")));
await tick(bakery().querySelector("[role=checkbox]"));
check("…and back", bakery().querySelector("[role=checkbox]").getAttribute("aria-checked") === "true" && !bakeryTile().classList.contains("todo"));
check(
  "a Bakery gets ⚡ and no silo — farms take silos, factories take power",
  bakery().querySelectorAll(".schip").length === 1 &&
    /⚡/.test(bakery().querySelector(".schip").textContent),
  bakery().querySelector(".schip")?.textContent
);

// One popover at a time.
await openRow("Crown Falls", "Sawmill");
check(
  "opening another tile shuts the first",
  !bakery() && !!popFor("Sawmill") && document.querySelectorAll(".invpop").length === 1,
  `${document.querySelectorAll(".invpop").length} open: ${[...document.querySelectorAll(".invpop")].map((e) => e.textContent.slice(0, 30)).join(" | ")}`
);
await shutRow();
check("✓ Done shuts it again", !document.querySelector(".invpop"));

// Power one of the two bakeries, and read it back on the tile.
await openRow("Crown Falls", "Bakery");
await fire(bakery().querySelector('.schip button[aria-label="One powered building more"]'));
check("open, what's fitted reads as plain words", bakery().querySelector(".invmods")?.textContent.trim() === "⚡ 1/2", bakery().querySelector(".invmods")?.textContent);
await shutRow();
check(
  "shut again, the tile says what's fitted",
  bakeryTile().textContent.includes("⚡ 1/2") && bakeryTile().getAttribute("aria-label") === "Bakery ×2 — ⚡ 1/2",
  bakeryTile().getAttribute("aria-label")
);

// A silo'd farm is the other counter. Add one through the real add row.
const addBldg = () =>
  [...blockFor("Crown Falls").querySelectorAll(".plrow input")].find((el) =>
    (el.placeholder || "").startsWith("Add building")
  );
const farmQty = blockFor("Crown Falls").querySelector('[aria-label="Building quantity on Crown Falls"]');
await setValue(farmQty, "2");
await setValue(addBldg(), "Sheep Farm");
await act(async () => {
  addBldg().dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
});
const sheepTile = () => tileOf("Crown Falls", "Sheep Farm");
const sheep = () => popFor("Sheep Farm");
check("the farm batch is listed and quantity resets", farmQty.value === "1" && sheepTile()?.getAttribute("aria-label").includes("×2"), blockFor("Crown Falls").textContent);
await openRow("Crown Falls", "Sheep Farm");
// One more farm, then two of the three silo'd.
await fire(countUp(sheep()));
await fire(sheep().querySelector('.schip button[aria-label="One silo more"]'));
await fire(sheep().querySelector('.schip button[aria-label="One silo more"]'));
check(
  "a farm gets a silo and no ⚡",
  sheep().querySelectorAll(".schip").length === 1 &&
    /silo/.test(sheep().querySelector(".schip").textContent),
  sheep().querySelector(".schip")?.textContent
);
await shutRow();
check(
  "a part-silo'd farm reads as words too",
  sheepTile().getAttribute("aria-label") === "Sheep Farm ×3 — silos 2/3",
  sheepTile().getAttribute("aria-label")
);

// The A→Z sort reorders the tiles on screen only, so the open one has to keep
// pointing at the building you pressed — the lesson build 82 learnt on the
// fleet.
await openRow("Crown Falls", "Sheep Farm");
const azBtn = [...blockFor("Crown Falls").querySelectorAll(".linkbtn")].find(
  (b) => b.textContent.trim() === "A→Z"
);
await fire(azBtn);
check(
  "after sorting, the open popover is still the Sheep Farm",
  !!sheep() && !bakery(),
  document.querySelector(".invpop")?.textContent
);
// …and editing it still reaches the right building.
await fire(countUp(sheep()));
check(
  "and ＋ lands on that building, not the one now in its old place",
  JSON.parse(localStorage.getItem("anno_island_checks"))["Crown Falls"].find(
    (c) => c.t === "Sheep Farm"
  ).n === 4,
  localStorage.getItem("anno_island_checks")
);
await shutRow();
await fire(azBtn);

// Removing from the popover clears it rather than leaving the next building
// open in its place.
await openRow("Crown Falls", "Sheep Farm");
await fire(btnIn(sheep(), "Remove building"));
check("✕ removes the item", !sheepTile(), blockFor("Crown Falls").textContent);
check(
  "…and leaves no popover open behind it",
  !document.querySelector(".invpop"),
  document.querySelector(".invpop")?.textContent
);

// A linked four-bakery plan starts with two built, and a seeded gap.
await act(async () => app.unmount());
localStorage.setItem("anno_island_plans", JSON.stringify({
  "Crown Falls": { name: "Bread", st: { ...E.DEFAULT_STATE, sel: { bread: { mode: "fac", val: 4 } } } },
}));
localStorage.setItem("anno_island_checks", JSON.stringify({
  "Crown Falls": [{ t: "Bakery", done: true, n: 2 }, { t: "Flour Mill", done: false, n: 2 }],
}));
app = await mount();
// A building's own controls live in its popover, portalled out of the card.
const control = label => blockFor("Crown Falls").querySelector(`[aria-label="${label}"]`) ||
  document.querySelector(`.invpop [aria-label="${label}"]`);
const left = () => control("Complete Bakery").closest(".constructionRow").lastElementChild.textContent;
const saved = () => JSON.parse(localStorage.getItem("anno_island_checks"))["Crown Falls"];
check("plan starts two bakeries short", left() === "2");
await openRow("Crown Falls", "Bakery");
await fire(control("Specialist for Bakery"));
await fire($(".ddpop .ddopt").find(o => o.textContent.includes("Feras")));
check("50% specialist on both bakeries saves one build", left() === "1", left());
const commitNumber = async (el, value) => {
  await act(async () => { el.focus(); el.value = String(value); el.blur(); });
};
await commitNumber(control("Buildings covered for Bakery"), 1);
check("one covered bakery leaves 1.5 buildings of demand", left() === "2", left());
await commitNumber(control("Total productivity for Bakery"), 200);
check("manual total replaces the specialist", left() === "1" && !saved()[0].productivity.specialist);
await tick(control("Complete Bakery"));
check("tick adds only the remaining bakery", left() === "✓" && saved()[0].n === 3);
await tick(control("Complete Bakery"));
check("untick removes one bakery", left() === "1" && saved()[0].n === 2);
await fire(control("One more Flour Mill"));
check("seeded two-mill gap starts at one built", saved()[1].done && (saved()[1].n || 1) === 1);
await act(async () => app.unmount());
app = await mount();
// Build 210: type the t/min the game shows — 2 bakeries making 5 t/min is
// 250% over both; emptying the box hands the line back to the app's sums.
await openRow("Crown Falls", "Bakery");
await commitNumber(control("Tonnes per minute for Bakery"), 5);
check("typed t/min is stored as the line's total %",
  saved()[0].productivity.percent === 250 && saved()[0].productivity.covered === 2 && !saved()[0].productivity.specialist,
  JSON.stringify(saved()[0]));
check("the tile says what was typed", /5 t\/min typed/.test(tileOf("Crown Falls", "Bakery").getAttribute("aria-label")),
  tileOf("Crown Falls", "Bakery").getAttribute("aria-label"));
await act(async () => { const el = control("Tonnes per minute for Bakery"); el.focus(); el.value = ""; el.blur(); });
check("emptying the t/min box removes the override", !saved()[0].productivity, JSON.stringify(saved()[0]));
// Build 216: fit a specialist from the building itself — the Baker makes
// bread from Grain — and type a swap for one the list does not have.
{
  const fitted = () => JSON.parse(localStorage.getItem("anno_island_items") || "{}")["Crown Falls"] || {};
  const typeIn = async (el, value) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(el, value);
      el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  };
  await typeIn(control("Specialist working in Bakery"), "Baker");
  await fire(control("Fit specialist in Bakery"));
  check("a specialist fitted on the building lands in the Trade Union", (fitted().tu || []).includes("Baker"), JSON.stringify(fitted()));
  check("…and shows on the building", !!control("Remove Baker from Bakery"));
  await fire(control("Remove Baker from Bakery"));
  check("…and comes out again", !(fitted().tu || []).includes("Baker"), JSON.stringify(fitted()));
  await typeIn(control("Good Bakery takes instead"), "Grain");
  await fire(control("Set what Bakery takes instead"));
  check("a typed swap is stored for the building", (fitted().swaps || []).includes("Bakery|Flour>Grain"), JSON.stringify(fitted()));
  await fire(control("Remove Grain instead of Flour on Bakery"));
  check("…and removed", !(fitted().swaps || []).length, JSON.stringify(fitted()));
}
await commitNumber(control("Total productivity for Bakery"), 200);
await commitNumber(control("Buildings covered for Bakery"), 1);
await shutRow();
check("manual productivity and coverage survive remount", left() === "1" && tileOf("Crown Falls", "Bakery").getAttribute("aria-label").includes("200%"));
// Two Bakeries, one at 200%, need 3 Flour/min. One mill makes 2.
// Both mills and the Malthouse reserve 2 Grain/min each, plus silo feed.
check("the boosted bakery needs a second mill", !!control("Build 1 × Flour Mill"));
await tick(control("Build 7 × Grain Farm"));
check("ledger tick fills the shortage", saved().find(c => c.t === "Grain Farm")?.n === 7 &&
  !control("Build 7 × Grain Farm") && !control("Build 1 × Grain Farm"), JSON.stringify(saved()));

const { planCheck } = await import(path.join(out, "lib/plancheck.js"));
const breadPlan = { ...E.DEFAULT_STATE, sel: { bread: { mode: "fac", val: 4 } } };
const afterTrade = planCheck(breadPlan, [], [
  { name: "Bread", produced: 4, imp: [{ from: "A", tpm: 4 }], exp: [{ to: "B", tpm: 1 }] },
]);
check("plan credits imports once and reserves exports", afterTrade.rows.find(r => r.good === "Bread").remaining === 1);

await act(async () => app.unmount());
localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Crown Falls"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ "Crown Falls": "ow" }));
localStorage.setItem("anno_island_checks", JSON.stringify({ "Crown Falls": [
  { t:"Red Pepper Farm", done:true, n:2 }, { t:"Artisanal Kitchen", done:true, n:2 }
]}));
app = await mount();
if (popToggle("Crown Falls").getAttribute("aria-expanded") !== "true") await fire(popToggle("Crown Falls"));
const chooseCap = async label => {
  await fire(blockFor("Crown Falls").querySelector(".taskpopcap"));
  await fire($(".ddpop .ddopt").find(o => o.textContent.includes(label)));
};
await chooseCap("Artisans");
const maxArtisans = () => blockFor("Crown Falls").querySelector('[aria-label="Population cap for Artisans on Crown Falls"]');
const capSetting = () => JSON.parse(localStorage.getItem("anno_island_setups"))["Crown Falls"].growth;
await act(async () => { const input = maxArtisans(); input.focus(); input.value="700"; input.blur(); });
check("resident details save an Artisan cap",capSetting().capCount===700 && maxArtisans().value==="700");
await chooseCap("Workers");
check("changing tier clears the previous headcount",!maxArtisans() && !capSetting().capCount);
await chooseCap("any tier");
await fire(popToggle("Crown Falls"));
await openRow("Crown Falls", "Red Pepper Farm");
const selectSeed = async name => {
  await fire(control("Specialist for Red Pepper Farm"));
  await fire($(".ddpop .ddopt").find(o => o.textContent.startsWith(name)));
};
const socket = () => JSON.parse(localStorage.getItem("anno_island_items"))["Crown Falls"] || {};
await selectSeed("Red Pepper Seeds");
check("standard seeds supply fertility separately and reduce output",saved()[0].productivity?.percent === 85 &&
  socket().tu.includes("Red Pepper Seeds") && !socket().fert &&
  blockFor("Crown Falls").textContent.includes("Red Peppers 85%"),JSON.stringify(saved()));
check("two seeded farms leave one more to build",!!control("Build 1 × Red Pepper Farm"));
const ashInput = control("Specialist working in Red Pepper Farm");
await act(async () => {
  Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,"value").set.call(ashInput,"Wood Ash");
  ashInput.dispatchEvent(new dom.window.Event("input",{bubbles:true}));
});
await fire(control("Fit specialist in Red Pepper Farm"));
const ashBox = () => control("Wood Ash coverage for Red Pepper Farm");
const outputPepper = () => control("Tonnes per minute for Red Pepper Farm").placeholder;
check("Wood Ash covers both seeded farms",ashBox().value==="2" && outputPepper()==="1.15" &&
  !control("Build 1 × Red Pepper Farm") && blockFor("Crown Falls").textContent.includes("Red Peppers 115%"));
await commitNumber(ashBox(),1);
check("one covered pepper farm balances two kitchens",outputPepper()==="1");
await commitNumber(ashBox(),0);
check("zero coverage keeps the seed penalty",outputPepper()==="0.85" && !!control("Build 1 × Red Pepper Farm"));
await commitNumber(ashBox(),2);
await fire(control("Remove Wood Ash from Red Pepper Farm"));
check("removing Wood Ash retains the seed",!ashBox() && outputPepper()==="0.85" && !!control("Build 1 × Red Pepper Farm"));
await selectSeed("Quality Red Pepper Seeds");
check("quality seeds replace ordinary seeds and clear the extra farm",saved()[0].productivity?.percent === 100 &&
  socket().tu.length === 1 && !control("Build 1 × Red Pepper Farm"));
await selectSeed("Hybrid Red Pepper Seeds");
check("hybrid seed applies its bonus",saved()[0].productivity?.percent === 125);
await fire(control("Remove Hybrid Red Pepper Seeds from Red Pepper Farm"));
check("removing seeds restores normal output and removes supplied fertility",!saved()[0].productivity && !socket().tu);
await selectSeed("Red Pepper Seeds");
await shutRow();
await tick(control("Build 1 × Red Pepper Farm"));
check("new pepper farms inherit full seed coverage",saved()[0].n === 3 && saved()[0].productivity?.covered === 3,JSON.stringify(saved()));
await act(async () => app.unmount());
localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Taborime"]));
localStorage.setItem("anno_island_regions", JSON.stringify({Taborime:"en"}));
localStorage.setItem("anno_island_checks", JSON.stringify({Taborime:[
  {t:"Sanga Farm",done:true}, {t:"Goat Farm",done:true,n:2}, {t:"Dry-House",done:true}
]}));
app = await mount();
const enFarms = () => JSON.parse(localStorage.getItem("anno_island_checks")).Taborime;
const enControl = label => document.querySelector(`[aria-label="${label}"]`);
check("a dry Sanga Farm leaves the Dry-House short",!!enControl("Build 1 × Sanga Farm"));
const pastureOut = t => enControl("Tonnes per minute for "+t).placeholder;
await openRow("Taborime","Sanga Farm");
await fire(btnIn(popFor("Sanga Farm"),"Irrigated"));
check("one irrigated Sanga doubles and removes the dry-house shortfall",enFarms()[0].irrigated===1 &&
  pastureOut("Sanga Farm")==="2" && !enControl("Build 1 × Sanga Farm"));
await fire(btnIn(popFor("Sanga Farm"),"Irrigated"));
check("turning off irrigation restores normal production",!enFarms()[0].irrigated && pastureOut("Sanga Farm")==="1");
await openRow("Taborime","Goat Farm");
await fire(enControl("One irrigated farm more"));
check("a pair of goat farms can have one irrigated pasture",enFarms()[1].irrigated===1 && pastureOut("Goat Farm")==="3");
await shutRow();
await act(async () => app.unmount());
app = await mount();
await openRow("Taborime","Goat Farm");
check("partial irrigation survives reload",pastureOut("Goat Farm")==="3");
await fire(enControl("One irrigated farm fewer"));
check("removing irrigation clears only the water bonus",pastureOut("Goat Farm")==="2");
await openRow("Taborime","Dry-House");
check("the Dry-House cannot be irrigated",!btnIn(popFor("Dry-House"),"Irrigated"));
await shutRow();
await act(async () => app.unmount());
localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Crown Falls"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ "Crown Falls": "ow" }));
localStorage.setItem("anno_island_pop", JSON.stringify({ "Crown Falls": { workers: 100 } }));
app = await mount();
const toBuild = building => [...blockFor("Crown Falls").querySelectorAll(".buildtile [role=checkbox]")]
  .find(el => el.getAttribute("aria-label").endsWith("× " + building));
check("pig farms appear before recording a slaughterhouse", !!toBuild("Pig Farm") && !!toBuild("Slaughterhouse"));
const chainFor = good => [...blockFor("Crown Falls").querySelectorAll(".supplyChain")]
  .find(el => el.querySelector("strong")?.textContent === good);
check("the Sausages shortage pairs its rate with both steps",
  /t\/min short.*Pig Farm.*Slaughterhouse/.test(chainFor("Sausages")?.textContent));
await fire(btnIn(blockFor("Crown Falls"), "Compact list"));
check("compact view keeps the build actions", !chainFor("Sausages") && !!toBuild("Pig Farm"));
await fire(btnIn(blockFor("Crown Falls"), "Group by good"));
await tick(toBuild("Pig Farm"));
await fire(blockFor("Crown Falls").querySelector(".buildReceipt button"));
check("undo restores the farm shortage and removes the newly added inventory line",
  !!toBuild("Pig Farm") && !tileOf("Crown Falls", "Pig Farm"));
await tick(toBuild("Pig Farm"));
check("recording farms leaves the slaughterhouse outstanding", !toBuild("Pig Farm") && !!toBuild("Slaughterhouse"));
await tick(toBuild("Slaughterhouse"));
check("recording the factory does not ask for the same farms twice", !toBuild("Pig Farm") && !toBuild("Slaughterhouse"));

// Two islands with identical populations. A legacy save-wide selection
// remains the default until each island gets its own priorities.
await act(async () => app.unmount());
localStorage.clear();
localStorage.setItem("anno_isle_shut", "[]"); // Exercise the saved Open all preference.
localStorage.setItem("anno_islands", JSON.stringify(["Crown Falls", "Ditchwater"]));
// (Build 165: lifestyle needs unlock off the SAVE's headcount — Workers' Rum
// at 500 Artisans, Beef at 1 — so a third island supplies the Artisans.)
// (Build 208: and it waits for the Rum Distillery, 100 Jornaleros.)
localStorage.setItem("anno_island_pop", JSON.stringify({ "Crown Falls": { workers: 1000 }, Ditchwater: { workers: 1000 }, Uptown: { artisans: 500, jornaleros: 100 } }));
localStorage.setItem("anno_pop_cfg", JSON.stringify({ cons: 100, lifestyle: true, supply: { "Crown Falls": { basic: true, wants: true, lifestyle: "all" } } }));
app = await mount();
const crown = "Crown Falls";
const showsGood = (name, good) => !!ledgTile(name, good);
check("legacy lifestyle setting applies to both islands", showsGood(crown,"Rum") && showsGood("Ditchwater","Rum"));
await fire(popToggle(crown));
const supplyPanel = () => blockFor(crown).querySelector(".supplyChoices");
const choices = title => [...supplyPanel().querySelectorAll("details")].find(d => d.textContent.startsWith(title));
await fire(choices("Lifestyle").querySelector("summary"));
await fire(btnIn(choices("Lifestyle"), "Clear all"));
check("clearing lifestyle only affects this island", !showsGood(crown,"Rum") && showsGood("Ditchwater","Rum"));
await tick(control("Supply Rum on Crown Falls"));
check("one lifestyle good creates its own priority group", showsGood(crown,"Rum") &&
  !showsGood(crown,"Beef") && [...blockFor(crown).querySelectorAll(".buildList .buildgrp")]
    .some(group => group.textContent.includes("Lifestyle needs") && group.textContent.includes("Rum")));
const category = text => [...supplyPanel().querySelectorAll("label")].find(l => l.textContent.includes(text)).querySelector("[role=checkbox]");
await fire(choices("Happiness").querySelector("summary"));
check("legacy wants include both goods", showsGood(crown,"Beer") && showsGood(crown,"Schnapps"));
await fire(btnIn(choices("Happiness"), "Clear all"));
check("wants can be disabled separately", !showsGood(crown,"Schnapps") && showsGood(crown,"Fish") && showsGood(crown,"Rum"));
await tick(control("Supply Beer on Crown Falls"));
check("beer alone adds brewery but no distillery", showsGood(crown,"Beer") && !showsGood(crown,"Schnapps") &&
  !!toBuild("Brewery") && !toBuild("Schnapps Distillery") && showsGood("Ditchwater","Schnapps"));
await fire(btnIn(choices("Happiness"), "Select all"));
check("all brings back schnapps", showsGood(crown,"Schnapps"));
await tick(control("Supply Schnapps on Crown Falls"));
await tick(category("Basic needs"));
check("basic off keeps chosen lifestyle good", !showsGood(crown,"Fish") && showsGood(crown,"Rum"));
await act(async () => app.unmount());
app = await mount();
check("beer selection survives reload", showsGood(crown,"Beer") && !showsGood(crown,"Schnapps"));
check("individual choices persist on reload", showsGood(crown,"Rum") && !showsGood(crown,"Beef") &&
  !showsGood(crown,"Fish") && showsGood("Ditchwater","Beef") && showsGood("Ditchwater","Fish"));

await act(async () => app.unmount());
localStorage.setItem("anno_pop_cfg", JSON.stringify({
  supply: { "Crown Falls": { basic: true, wants: false, lifestyle: ["Rum"] } },
}));
app = await mount();
check("legacy disabled wants stay off without changing lifestyle", !showsGood(crown,"Beer") &&
  !showsGood(crown,"Schnapps") && showsGood(crown,"Rum") && showsGood("Ditchwater","Beer"));

// Each harbour settles its own exchanges, even on an empty industry island.
await act(async () => app.unmount());
localStorage.clear();
localStorage.setItem("anno_isle_shut", "[]"); // Exercise the saved Open all preference.
localStorage.setItem("anno_islands", JSON.stringify([crown, "Foundry", "Farm", "Old", "Manola"]));
localStorage.setItem("anno_island_regions", JSON.stringify({
  [crown]: "ct", Foundry: "ct", Farm: "ct", Old: "ow", Manola: "nw",
}));
const portItems = [{ t: "Docklands harbour", done: true }, { t: "Commuter pier", done: true }];
localStorage.setItem("anno_island_checks", JSON.stringify({
  [crown]: portItems, Foundry: [{t: "Sheep Farm", done: true}], Farm: portItems, Old: portItems,
}));
localStorage.setItem("anno_island_setups", JSON.stringify({
  [crown]: { role: "capital", minutes: 10, balances: { Workers: -100 },
    deals: [{ give: "Soap", giveTons: 10, take: "Fish", takeTons: 30, active: true }] },
  Farm: { role: "workforce", balances: { Workers: 500 } },
  Old: { balances: { Workers: 999 } },
}));
app = await mount();
const foundry = () => blockFor("Foundry");
const port = () => foundry().querySelector(".portPlan");
const expandPort = async () => {
  await act(async () => {
    port().open = true;
    port().dispatchEvent(new dom.window.Event("toggle"));
  });
};
await expandPort();
check("no Docklands settings in New World", !blockFor("Manola").querySelector(".portPlan"));
await fire(port().querySelector('[aria-label="Role of Foundry"]'));
await fire($(".ddpop .ddopt").find(el => el.textContent.includes("Dirty industry")));
check("industry plans pier and full Docklands without building them", port().textContent.includes("Pier planned") &&
  port().textContent.includes("Docklands planned") &&
  JSON.parse(localStorage.getItem("anno_island_checks")).Foundry.every(c => c.t === "Sheep Farm"));
const field = label => port().querySelector(`[aria-label="${label}"]`);
await tick(field("Commuter pier built on Foundry"));
await commitNumber(field("Foundry local Workers balance"), -200);
check("commuter totals only include connected Cape islands", port().textContent.includes("Pool +200"), port().textContent);
check("planning a harbour leaves the contract form closed", !field("Export good") && port().textContent.includes("Docklands contracts"));
await tick(field("Docklands built on Foundry"));
check("building a harbour opens its contract editor", !!field("Export good"));
for (const [label, value] of [["Minutes per visit at Foundry","20"],["Export good","Wool"],["Tonnes exported","20"],
  ["Import good","Fish"],["Tonnes imported","40"]]) await setValue(field(label), value);
await fire(btnIn(port(), "Add contract"));
const dockText = name => ledgTiles(name).map(b => b.getAttribute("aria-label")).join(" | ");
check("planned contract leaves the ledger unchanged", !dockText("Foundry").includes("Docklands +"));
await tick(field("Activate Fish contract at Foundry"));
check("running harbour exchanges 1 Wool/min for 2 Fish/min", dockText("Foundry").includes("Docklands −1") &&
  dockText("Foundry").includes("Docklands +2"), dockText("Foundry"));
check("Crown Falls keeps separate contract", dockText(crown).includes("Docklands +3"), dockText(crown));
await act(async () => app.unmount());
app = await mount();
check("independent running contracts survive reload", dockText(crown).includes("Docklands +3") && dockText("Foundry").includes("Docklands +2"));
await expandPort();
await tick(field("Docklands built on Foundry"));
check("removing one harbour suspends only its contracts", !dockText("Foundry").includes("Docklands +") && dockText(crown).includes("Docklands +3"));

// --- the ＋ rides the tile (build 192) ---------------------------------------
// Adding a building is the press made most, so it sits on the tile itself:
// no popover opens. On a tile not built yet the same button ticks it built.
await act(async () => app.unmount());
localStorage.setItem("anno_island_checks", JSON.stringify({
  "Crown Falls": [{ t: "Bakery", done: true, n: 2 }, { t: "Flour Mill", done: false }],
}));
app = await mount();
const plusSaved = () => JSON.parse(localStorage.getItem("anno_island_checks"))["Crown Falls"];
const inventorySummary = () => blockFor("Crown Falls").querySelector(".isletuck > summary").textContent;
check("inventory counts quantities and separates plans", inventorySummary().includes("2 built · 1 planned"));
await fire(blockFor("Crown Falls").querySelector('[aria-label="Add another Bakery"]'));
check("inventory total follows the stepper", inventorySummary().includes("3 built · 1 planned"));
check("＋ on the tile adds a bakery", plusSaved()[0].n === 3, JSON.stringify(plusSaved()[0]));
check("…without opening the popover", !document.querySelector(".invpop"));
check("the ＋ is not counted as a tile", bodyOf("Crown Falls") === 2, String(bodyOf("Crown Falls")));
await fire(blockFor("Crown Falls").querySelector('[aria-label="Mark Flour Mill built"]'));
check("＋ on an unbuilt tile ticks it built, one of them", plusSaved()[1].done === true && (plusSaved()[1].n || 1) === 1,
  JSON.stringify(plusSaved()[1]));

// --- an import says so (build 193) -------------------------------------------
// Picking "import X…" used to take the chip off the build list and leave
// nothing behind. Each arriving good now has a line: where from, how much, and
// plainly when the source has nothing spare.
await act(async () => app.unmount());
localStorage.clear();
localStorage.setItem("anno_isle_shut", "[]"); // Exercise the saved Open all preference.
localStorage.setItem("anno_islands", JSON.stringify(["Crown Falls", "Ditchwater"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ "Crown Falls": "ow", Ditchwater: "ow" }));
localStorage.setItem("anno_island_pop", JSON.stringify({ "Crown Falls": { farmers: 200 } }));
localStorage.setItem("anno_island_checks", JSON.stringify({
  Ditchwater: [{ t: "Fishery", done: true, n: 2 }],
}));
localStorage.setItem("anno_island_links", JSON.stringify([
  { good: "Fish", from: "Ditchwater", to: "Crown Falls" },
  { good: "Schnapps", from: "Ditchwater", to: "Crown Falls" },
]));
app = await mount();
const incs = () => [...blockFor("Crown Falls").querySelectorAll(".buildinctile")].map(e => e.getAttribute("aria-label"));
check("an imported good is listed with where it comes from and how much",
  incs().some(t => /^Fish from Ditchwater: [\d.]+ t\/min/.test(t)), incs().join(" | "));
check("a link with nothing behind it says so",
  incs().some(t => t.startsWith("Schnapps from Ditchwater: nothing spare there yet")), incs().join(" | "));
await fire(blockFor("Crown Falls").querySelector('[aria-label="Stop importing Schnapps from Ditchwater"]'));
check("✕ on the line unlinks it", !incs().some(t => t.startsWith("Schnapps")) &&
  JSON.parse(localStorage.getItem("anno_island_links")).length === 1, incs().join(" | "));

// Island audit works with actual stock, including paused groups, on an
// unpopulated island. Verifying a zero must never create a building.
await act(async () => app.unmount());
localStorage.clear();
localStorage.setItem("anno_isle_shut", "[]"); // Exercise the saved Open all preference.
localStorage.setItem("anno_islands", JSON.stringify(["Cape", "Manola"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ Cape: "ct", Manola: "nw" }));
localStorage.setItem("anno_island_checks", JSON.stringify({ Cape: [
  { t: "Bakery", done: true, off: true, n: 2, e: 1 },
  { t: "bakery", done: true, n: 3, productivity: { percent: 120, covered: 2 } },
  { t: "Flour Mill", done: false, n: 7 },
  { t: "My warehouse", done: true },
  { t: "Sheep Farm", done: true, off: true, s: 1 },
] }));
app = await mount();
const auditControl = label => document.querySelector(`[aria-label="${label}"]`);
const auditClick = label => fire(auditControl(label));
const verified = name => auditControl("Verify " + name)?.getAttribute("aria-checked") === "true";
const recorded = name => auditControl("Recorded " + name)?.textContent;
const capeLines = () => JSON.parse(localStorage.getItem("anno_island_checks")).Cape;
await auditClick("Manage Cape");
await auditClick("Audit Cape");
check("Cape uses Old World options and keeps custom entries",
  recorded("Fishery") === "0" && !recorded("Hacienda Potato Farm") && recorded("My warehouse") === "1");
check("paused and running groups count once each, planned quantities count as zero",
  recorded("Bakery") === "5" && recorded("Flour Mill") === "0");
const beforeAudit = JSON.stringify(capeLines());
await auditClick("Verify Fishery");
await auditClick("Verify Bakery");
check("verification including zero leaves inventory untouched",
  verified("Fishery") && verified("Bakery") && JSON.stringify(capeLines()) === beforeAudit);
await act(async () => app.unmount());
app = await mount();
await auditClick("Manage Cape");
await auditClick("Audit Cape");
check("checks and date survive reload", verified("Fishery") && verified("Bakery") &&
  document.querySelector('[role="dialog"] time')?.dateTime.startsWith(new Date().toISOString().slice(0,10)));
await auditClick("Decrease Bakery");
await auditClick("Increase Bakery");
check("an edited count needs rechecking even after reversing it",
  !verified("Bakery") && verified("Fishery") && recorded("Bakery") === "5");
check("mixed groups retain pause, power and productivity",
  capeLines()[0].off && capeLines()[0].e === 1 && capeLines()[1].productivity.covered === 2);
await auditClick("Increase Sheep Farm");
check("a paused group stays paused with its silo", capeLines()[4].off && capeLines()[4].s === 1 && recorded("Sheep Farm") === "2");
await auditClick("Increase Flour Mill");
check("one mill built from a proposed seven", recorded("Flour Mill") === "1");
await auditClick("Increase Fishery");
check("first addition clears verified zero", !verified("Fishery") && recorded("Fishery") === "1");
check("correcting the last verified count retains the date", !!document.querySelector('[role="dialog"] time'));
await auditClick("Decrease Fishery");
await auditClick("Verify Fishery");
check("can return to verified zero", verified("Fishery") && recorded("Fishery") === "0" && auditControl("Decrease Fishery").disabled);
const auditButton = text => $('[role="dialog"] button').find(b => b.textContent === text);
await fire(auditButton("Unchecked only"));
check("filter hides verified zero and leaves outstanding entries", !recorded("Fishery") && recorded("Bakery") === "5");
await fire(auditButton("Unchecked only"));
const beforeReset = JSON.stringify(capeLines());
await fire(auditButton("Start over"));
await fire(document.querySelector('[role="dialog"] form button[type="submit"]'));
check("reset clears only audit progress", !verified("Fishery") && !document.querySelector('[role="dialog"] time') &&
  JSON.stringify(capeLines()) === beforeReset);
await auditClick("Verify Fishery");
await fire(document.querySelector('[data-slot="dialog-close"]'));
await auditClick("Manage Manola");
await auditClick("Audit Manola");
check("a second island has its own region and progress", recorded("Hacienda Potato Farm") === "0" &&
  !document.querySelector('[role="dialog"] time') && !recorded("Bakery"));
await act(async () => app.unmount());

localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Reef"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ Reef: "en" }));
app = await mount();
const goUpTo = () => blockFor("Reef").querySelector('[aria-label="Go up to"]');
await fire(goUpTo());
await fire($(".ddpop .ddopt").find(el => el.textContent.includes("Goat Milk")));
check("Go up to saves directly without an island role",
  JSON.parse(localStorage.getItem("anno_island_setups")).Reef.purpose?.through === "shepherds/goat_milk");
await fire(goUpTo());
await fire($(".ddpop .ddopt").find(el => el.textContent === "No limit"));
check("No limit clears the stopping point", !JSON.parse(localStorage.getItem("anno_island_setups")).Reef.purpose);
const purposePanel = blockFor("Reef").querySelector(".purposePlan:not(.houseAddition)");
await act(async () => {
  purposePanel.open = true;
  purposePanel.dispatchEvent(new dom.window.Event("toggle"));
});
await fire(purposePanel.querySelector('[aria-label="Production goal"]'));
await fire($(".ddpop .ddopt").find(el => el.textContent.trim() === "Lobsters"));
await setValue(purposePanel.querySelector('[aria-label="Export tonnes per minute"]'), "2");
check("workforce is visible before saving", purposePanel.textContent.includes("100 needed") &&
  !JSON.parse(localStorage.getItem("anno_island_setups") || "{}").Reef?.purpose);
await fire(btnIn(purposePanel, "Save purpose"));
check("island purpose shows the workers supplying themselves", purposePanel.textContent.includes("100 needed"));
await fire(purposePanel.querySelector('[aria-label="Only import on Reef"]'));
await fire($(".ddpop .ddopt").find(el => el.textContent.trim() === "Goat Milk"));
check("an import-only pick replans staffing immediately", purposePanel.textContent.includes("70 needed") &&
  purposePanel.textContent.includes("Import Goat Milk"));
await act(async () => app.unmount());

localStorage.clear();
localStorage.setItem("anno_islands", JSON.stringify(["Steelworks"]));
localStorage.setItem("anno_island_regions", JSON.stringify({ Steelworks: "ow" }));
localStorage.setItem("anno_island_setups", JSON.stringify({ Steelworks: { houses: { farmers: 1, workers: 1 } } }));
app = await mount();
const steel = blockFor("Steelworks").querySelector(".purposePlan:not(.houseAddition)");
await act(async () => {
  steel.open = true;
  steel.dispatchEvent(new dom.window.Event("toggle"));
});
await fire(steel.querySelector('[aria-label="Production goal"]'));
await fire($(".ddpop .ddopt").find(el => el.textContent.trim() === "Steel"));
const rate = steel.querySelector('[aria-label="Export tonnes per minute"]');
await setValue(rate, "6");
check("steel includes new housing beyond recorded houses", steel.textContent.includes("830 needed") &&
  steel.textContent.includes("660 needed"), steel.textContent);
await setValue(rate, "4");
check("less steel needs fewer people", steel.textContent.includes("630 needed") && steel.textContent.includes("530 needed"), steel.textContent);
await act(async () => app.unmount());

let bad = 0;
for (const x of results) {
  console.log(`${x.ok ? "ok  " : "FAIL"} - ${x.name}${x.ok || !x.detail ? "" : "  << " + x.detail}`);
  if (!x.ok) bad++;
}
if (bad) {
  console.error(`\n${bad} check(s) failed`);
  process.exit(1);
}
console.log("\nISLAND FOLDING VERIFIED");
