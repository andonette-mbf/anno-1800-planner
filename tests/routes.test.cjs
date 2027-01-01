// The route board (src/lib/routes.ts, build 133) — every trade run in one
// list, with what's wrong with it.
//
// Like the ledger, this has no golden reference: it answers a question the
// legacy app never asked. So every expectation below is hand-derived, with the
// working shown, and the ledgers are REAL ones — built by `islandLedger` and
// settled by `applyTrade` — rather than hand-typed rows, because the whole
// point of the board is that its tonnages are the island cards' own numbers
// read back off the `imp`/`exp` chips trade wrote. Hand-built rows would prove
// the arithmetic and miss the integration, which is where this could go wrong.
//
// Rates used throughout (Old World, ticked once, from data.json):
//   Lumberjack's Hut  +4 Wood        Sawmill      +4 Timber, −4 Wood
//   Sheep Farm        +2 Wool        Framework Knitters +2 Work Clothes, −2 Wool
//   Potato Farm       +2 Potatoes    Schnapps Distillery +2 Schnapps, −2 Potatoes
//   Fishery           +2 Fish        Pig Farm     +1 Pigs
//   Slaughterhouse    +1 Sausages, −1 Pigs
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

let failures = 0;
const fail = (m) => {
  console.error(`FAIL - ${m}`);
  failures++;
};
const ok = (m) => console.log(`ok - ${m}`);

const root = path.join(__dirname, "..");
const build = path.join(__dirname, "build");
execSync(
  // --jsx: routes.ts imports the ShipItem type from store.tsx, and ledger.ts
  // imports CheckItem. The imports are erased, but tsc still resolves them.
  `npx tsc src/lib/routes.ts --outDir tests/build --rootDir src/lib ` +
    `--module commonjs --target es2020 --resolveJsonModule --esModuleInterop ` +
    `--skipLibCheck --jsx react-jsx`,
  { cwd: root, stdio: "pipe" }
);
fs.mkdirSync(build, { recursive: true });
for (const f of ["data.json", "data-117.json"])
  fs.copyFileSync(path.join(root, "src/lib", f), path.join(build, f));
const L = require("./build/ledger.js");
const R = require("./build/routes.js");

const OW = 1;
const TRADE = "Trade route";
const HOLDS = { Schooner: 2, Clipper: 4, "Cargo Ship": 6, Gunboat: 1 };
// Gold a minute, from the same wiki table. Per cargo slot that is 7.5 for a
// Schooner against 43.8 for a Clipper — which is the whole reason the
// consolidation keeps the cheapest capable hull and not the biggest.
const UPKEEP = { Schooner: 15, Clipper: 175, "Cargo Ship": 500, Gunboat: 25 };
const near = (a, b) => Math.abs(a - b) < 1e-6;

/** Build the islands' ledgers exactly as TrackerView does: each island's own
 *  rows, then ONE `applyTrade` across all of them, since an export subtracts
 *  from its source and lands on its destination. */
function settle(isles, flows) {
  const ledgers = {};
  const regions = {};
  for (const [name, items] of Object.entries(isles)) {
    ledgers[name] = L.islandLedger(
      items.map((t) => (typeof t === "string" ? { t, done: true } : t)),
      "anno1800",
      OW
    );
    regions[name] = OW;
  }
  L.applyTrade(ledgers, regions, flows, "anno1800");
  return ledgers;
}

/** The board, with the fleet's own defaults filled in. */
function board({
  hubFor,
  isles,
  links = [],
  ships = [],
  islands,
  holds = HOLDS,
  slotTons = 50,
  upkeeps = UPKEEP,
}) {
  const flows = [
    ...links,
    ...ships.flatMap((s) =>
      s.from && s.to && s.cargo?.length
        ? s.cargo.map((g) => ({ good: g, from: s.from, to: s.to }))
        : []
    ),
  ];
  return R.routeBoard({
    hubFor,
    links,
    ships,
    islands: islands || Object.keys(isles),
    ledgers: settle(isles, flows),
    holds,
    slotTons,
    upkeeps,
    tradeJob: TRADE,
    gone: ["Destroyed", "Decommissioned"],
  });
}

const legOf = (b, from, to) => b.legs.find((l) => l.from === from && l.to === to);
const kinds = (leg) => (leg ? leg.notes.map((n) => n.kind).sort() : ["<no such leg>"]);
const hasKind = (leg, k) => !!leg && leg.notes.some((n) => n.kind === k);

// --- a healthy run: one link, one hull, the right tonnage -------------------
//
// Woodhaven makes +4 Wood and uses none. Millport has a Sawmill, which eats
// 4 Wood to make 4 Timber, so it is 4 short. The link carries exactly 4 — the
// whole surplus, the whole shortfall — and the Pelican is carrying it, so
// there is nothing to say about this run at all.
{
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"], Millport: ["Sawmill"] },
    links: [{ good: "Wood", from: "Woodhaven", to: "Millport" }],
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"] },
    ],
  });
  if (b.legs.length !== 1) fail(`one link + one ship on the same pair is ONE leg, got ${b.legs.length}`);
  const leg = legOf(b, "Woodhaven", "Millport");
  if (!leg) fail("the Woodhaven → Millport leg should exist");
  else {
    if (leg.notes.length) fail(`a healthy run should say nothing: ${JSON.stringify(kinds(leg))}`);
    if (leg.goods.length !== 1 || leg.goods[0].good !== "Wood")
      fail(`the leg carries Wood only: ${JSON.stringify(leg.goods)}`);
    else if (!near(leg.goods[0].tpm, 4))
      fail(`4 t/min of Wood moves, board says ${leg.goods[0].tpm}`);
    if (!leg.goods[0].linked) fail("the good is a ticked link and should say so");
    if (leg.goods[0].ships.join() !== "Pelican") fail("the Pelican should be named on the good");
    if (leg.ships.length !== 1 || leg.ships[0].holds !== 4)
      fail(`the Clipper's 4 cargo slots should come through: ${JSON.stringify(leg.ships)}`);
  }
  if (b.issues || b.ideas) fail(`a healthy run is 0 issues / 0 ideas, got ${b.issues}/${b.ideas}`);
  ok("healthy run — link + hull on one leg, carrying the ledger's own 4 t/min");
}

// --- a link with nothing carrying it ---------------------------------------
{
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"], Millport: ["Sawmill"] },
    links: [{ good: "Wood", from: "Woodhaven", to: "Millport" }],
    ships: [{ name: "Kestrel", type: "Schooner", doing: "Idle" }],
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  if (!hasKind(leg, "no-ship")) fail(`a carrier-less link must be flagged: ${JSON.stringify(kinds(leg))}`);
  if (leg && leg.ships.length) fail("no ship runs this leg");
  // The idle Kestrel is the hull that could take it — one nudge, off-leg.
  if (!b.loose.some((n) => n.kind === "idle"))
    fail(`an idle hull beside an uncarried run should be mentioned: ${JSON.stringify(b.loose)}`);
  ok("no-ship — a ticked link with no hull, and the idle hull that could take it");
}
{
  // …but an idle hull with every run carried is NOT news.
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"], Millport: ["Sawmill"] },
    links: [{ good: "Wood", from: "Woodhaven", to: "Millport" }],
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"] },
      { name: "Kestrel", type: "Schooner", doing: "Idle" },
    ],
  });
  if (b.loose.length) fail(`nothing uncarried means no idle nudge: ${JSON.stringify(b.loose)}`);
  ok("no-ship — the idle nudge stays quiet when every run has a carrier");
}

// --- two hulls on one good, and the idea that follows -----------------------
//
// Both ships run Woodhaven → Millport. Between them they carry Wood and
// Timber — 2 distinct goods — and BOTH hulls can hold two (Schooner 2 slots,
// Clipper 4), so one of them is spare. Which one is the build-136 question.
{
  const b = board({
    isles: {
      Woodhaven: ["Lumberjack's Hut", "Lumberjack's Hut", "Sawmill"],
      Millport: ["Framework Knitters"],
    },
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood", "Timber"] },
      { name: "Kestrel", type: "Schooner", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"] },
    ],
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  if (!hasKind(leg, "duplicate")) fail(`two hulls on Wood is a duplicate: ${JSON.stringify(kinds(leg))}`);
  const merge = leg && leg.notes.find((n) => n.kind === "merge");
  if (!merge) fail(`2 goods into one hull is a merge idea: ${JSON.stringify(kinds(leg))}`);
  else {
    if (!merge.idea) fail("a merge is an idea, not a fault");
    // Build 136 — the hull it keeps is the CHEAPEST that can do the job, not
    // the biggest. Both carry the 2 goods (Schooner 2 slots, Clipper 4), so
    // the 15-gold Kestrel stays and the 175-gold Pelican is freed. Keeping
    // the Clipper would have saved the 15 and spent the 175.
    if (!/^Kestrel \(Schooner\) alone covers/.test(merge.text))
      fail(`the cheap hull that can do the job is the one to keep: ${merge.text}`);
    if (!merge.text.includes("frees Pelican")) fail(`and the dear one is freed: ${merge.text}`);
    if (!merge.text.includes("saving 175 gold a minute"))
      fail(`the saving is the point, so it should be named: ${merge.text}`);
  }
  if (b.ideas !== 1) fail(`one idea here, got ${b.ideas}`);
  if (b.issues < 1) fail("the duplicate is still an issue");
  ok("duplicate + merge — two hulls on one good, and the cheap one that keeps it");
}
{
  // The same two ships, but between them they carry 3 goods and the biggest
  // hull is a 2-slot Schooner — so there is no merge to suggest.
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut", "Sheep Farm", "Potato Farm"], Millport: ["Sawmill"] },
    ships: [
      { name: "Kestrel", type: "Schooner", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood", "Wool"] },
      { name: "Tern", type: "Schooner", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Potatoes"] },
    ],
  });
  if (b.ideas) fail(`3 goods do not fit a 2-slot Schooner — no merge: ${b.ideas}`);
  ok("merge — not suggested when the goods don't fit the biggest hold");
}

{
  // A Schooner that CAN'T do the job is not a saving. Three goods need three
  // slots, so the 2-slot Kestrel is out and the Clipper is kept after all —
  // the cheap hull only wins when it is actually capable.
  const b = board({
    isles: {
      Woodhaven: ["Lumberjack's Hut", "Lumberjack's Hut", "Sawmill", "Sheep Farm"],
      Millport: ["Framework Knitters"],
    },
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood", "Timber", "Wool"] },
      { name: "Kestrel", type: "Schooner", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"] },
    ],
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  const merge = leg && leg.notes.find((n) => n.kind === "merge");
  if (!merge) fail(`3 goods still fit the Clipper: ${JSON.stringify(kinds(leg))}`);
  else if (!merge.text.startsWith("Pelican"))
    fail(`a Schooner can't hold 3 goods, so the Clipper is kept: ${merge.text}`);
  ok("merge — the cheap hull only wins when it can actually hold the run");
}
{
  // Nor is it a saving if it can't shift the tonnage. Both hulls are timed:
  // the Kestrel laps in 60 min (2 x 50 / 60 = 1.67 t/min) and the run has to
  // shift 4 t/min of Wood, so the cheap hull would block it. The Pelican laps
  // in 5 (40 t/min) and is kept despite costing more.
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"], Millport: ["Sawmill"] },
    links: [{ good: "Wood", from: "Woodhaven", to: "Millport" }],
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"], rt: 5 },
      { name: "Kestrel", type: "Schooner", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"], rt: 60 },
    ],
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  const merge = leg && leg.notes.find((n) => n.kind === "merge");
  if (!merge) fail(`the Pelican alone covers it: ${JSON.stringify(kinds(leg))}`);
  else if (!merge.text.startsWith("Pelican"))
    fail(`a hull that can't shift the tonnage is no saving: ${merge.text}`);
  ok("merge — a cheap hull that can't shift the tonnage is not a saving");
}
{
  // With no upkeep table (every game but 1800 today) it falls back to the old
  // rule — keep the biggest hold — and claims no saving it can't price.
  const b = board({
    isles: {
      Woodhaven: ["Lumberjack's Hut", "Lumberjack's Hut", "Sawmill"],
      Millport: ["Framework Knitters"],
    },
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood", "Timber"] },
      { name: "Kestrel", type: "Schooner", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"] },
    ],
    upkeeps: null,
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  const merge = leg && leg.notes.find((n) => n.kind === "merge");
  if (!merge || !merge.text.startsWith("Pelican"))
    fail(`without prices, the biggest hold is kept: ${merge && merge.text}`);
  if (merge.text.includes("saving")) fail(`and no saving is claimed: ${merge.text}`);
  ok("merge — a game with no upkeep table keeps the biggest hull and prices nothing");
}

// --- more goods than slots --------------------------------------------------
//
// A cargo slot holds up to 50 t of ONE good (Anno 1800 Wiki, Ships properties
// rev 27275), so 3 goods need 3 slots and a 2-slot Schooner cannot do it.
{
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut", "Sheep Farm", "Potato Farm"], Millport: ["Sawmill"] },
    ships: [
      {
        name: "Kestrel",
        type: "Schooner",
        doing: TRADE,
        from: "Woodhaven",
        to: "Millport",
        cargo: ["Wood", "Wool", "Potatoes"],
      },
    ],
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  if (!hasKind(leg, "overloaded")) fail(`3 goods in a 2-slot Schooner: ${JSON.stringify(kinds(leg))}`);
  ok("overloaded — 3 goods will not ride in a Schooner's 2 slots");
}
{
  // A hull we have no number for gets NO check rather than a guessed one.
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut", "Sheep Farm", "Potato Farm"], Millport: ["Sawmill"] },
    ships: [
      {
        name: "Nimbus",
        type: "Airship",
        doing: TRADE,
        from: "Woodhaven",
        to: "Millport",
        cargo: ["Wood", "Wool", "Potatoes"],
      },
    ],
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  if (hasKind(leg, "overloaded")) fail("an unknown hull size must not produce a made-up verdict");
  if (leg && leg.ships[0].holds !== undefined) fail("an unknown type carries no hold number");
  ok("overloaded — an unknown hull is left alone, not guessed at");
}

// --- needs vs things that can wait (build 137) -------------------------------
//
// From data.json: Bread and Work Clothes are population NEEDS, Beer is a WANT,
// and Timber, Bricks and Windows are finals no resident eats — construction
// materials. The urgency is read off the DESTINATION's row, because that is
// the end that cares what the good is for.
{
  const b = board({
    isles: {
      Yard: ["Lumberjack's Hut", "Lumberjack's Hut", "Sawmill", "Grain Farm", "Bakery"],
      Town: ["Fishery"],
    },
    ships: [
      { name: "Mule", type: "Schooner", doing: TRADE, from: "Yard", to: "Town", cargo: ["Timber", "Bread"] },
    ],
  });
  const leg = legOf(b, "Yard", "Town");
  const bread = leg && leg.goods.find((g) => g.good === "Bread");
  const timber = leg && leg.goods.find((g) => g.good === "Timber");
  if (!bread || bread.urgency !== "pop" || bread.catLbl !== "need")
    fail(`Bread is a population need: ${JSON.stringify(bread)}`);
  if (!timber || timber.urgency !== "build")
    fail(`Timber is a construction material, eaten by nobody: ${JSON.stringify(timber)}`);
  ok("urgency — Bread reads as a need, Timber as construction");
}
{
  // Over on slots: the good to drop is the least urgent one aboard. Three
  // goods in a 2-slot Schooner, and Bricks is the one nobody eats.
  const b = board({
    isles: {
      Yard: ["Lumberjack's Hut", "Sawmill", "Grain Farm", "Bakery", "Clay Pit", "Brick Factory"],
      Town: ["Fishery"],
    },
    ships: [
      {
        name: "Mule",
        type: "Schooner",
        doing: TRADE,
        from: "Yard",
        to: "Town",
        cargo: ["Bread", "Bricks", "Timber"],
      },
    ],
  });
  const leg = legOf(b, "Yard", "Town");
  const note = leg && leg.notes.find((n) => n.kind === "overloaded");
  if (!note) fail(`3 goods in 2 slots: ${JSON.stringify(kinds(leg))}`);
  else if (!/Drop \w+ \(construction\)\.$/.test(note.text) || note.text.includes("Bread ("))
    fail(`it should name a construction good to drop, never the Bread: ${note.text}`);
  ok("overloaded — the good it tells you to drop is the one nobody eats");
}
{
  // A run that is short on construction materials only is still short, but it
  // costs you time rather than population — and the note says exactly that
  // instead of reading like an emergency.
  const b = board({
    isles: { Yard: ["Lumberjack's Hut", "Sawmill"], Town: ["Carpenter"] },
    links: [{ good: "Timber", from: "Yard", to: "Town" }],
    ships: [
      { name: "Mule", type: "Schooner", doing: TRADE, from: "Yard", to: "Town", cargo: ["Timber"], rt: 600 },
    ],
  });
  const leg = legOf(b, "Yard", "Town");
  const note = leg && leg.notes.find((n) => n.kind === "short");
  if (!note) fail(`a 600-minute lap cannot keep up: ${JSON.stringify(kinds(leg))}`);
  else if (!note.detail?.includes("Slower construction"))
    fail(`a construction-only shortfall should say what it really costs: ${note.text}`);
  ok("short — a construction-only shortfall is time lost, not population");
}
{
  // With a need on the same run, the note names it instead: that IS the thing
  // at stake, and it must not be buried.
  const b = board({
    isles: { Yard: ["Grain Farm", "Bakery"], Town: ["Fishery"] },
    ships: [
      { name: "Mule", type: "Schooner", doing: TRADE, from: "Yard", to: "Town", cargo: ["Bread"], rt: 600 },
    ],
  });
  const leg = legOf(b, "Yard", "Town");
  const note = leg && leg.notes.find((n) => n.kind === "short");
  if (!note || !note.detail?.includes("Bread (a need)"))
    fail(`the need at stake should be named: ${note && note.text}`);
  ok("short — a need on the run is named as what's at stake");
}

{
  const ship={name:"Schooner #5",type:"Schooner",doing:TRADE,from:"Tally Ho",to:"Manchester",
    cargo:["Glass","Windows"],returnCargo:["Red Peppers"],collection:{trader:"Eli Bleakworth",returnTrader:"Sir Archibald Blake",minimums:[10,100]}};
  const links=[{good:"Red Peppers",from:ship.to,to:ship.from}];
  const input={isles:{"Tally Ho":[],"Manchester":[]},ships:[ship],links};
  const b=board(input);
  const cards=R.routeCards(b);
  if(cards.length!==1 || cards[0].ships[0].returnGoods[0]!=="Red Peppers" || b.legs.length!==2 ||
    !R.carries(ship,ship.to,ship.from,"Red Peppers")) fail("show both directions on one ship and retain both ledger flows");
  const mixed=board({...input,links:[...links,{...links[0],good:"Fish"}]});
  const reverse=R.routeCards(mixed).find(l=>l.from===ship.to);
  if(reverse?.goods.length!==1 || reverse.goods[0].good!=="Fish") fail("keep unrelated unassigned cargo visible");
  ok("return cargo belongs to its original carrier");
}
{
  const b=board({isles:{Fishlea:["Fishery","Sheep Farm"],Pantry:["Fishery","Sheep Farm"]},
    ships:[{name:"Gull",type:"Schooner",doing:TRADE,from:"Fishlea",to:"Pantry",cargo:["Fish","Wool"]}],
    hubFor:g=>g==="Fish"?"Pantry":undefined});
  const warning=legOf(b,"Fishlea","Pantry").notes.find(n=>n.kind==="covered");
  if(!warning?.text.includes("Wool") || warning.text.includes("Fish")) fail("only the selected hub good is exempt");
  ok("a goods hub can make its own stock");
}

{
  const b=board({isles:{Fishlea:["Fishery","Sheep Farm"],Pantry:["Fishery","Sheep Farm"]},
    ships:[{name:"Gull",type:"Schooner",doing:TRADE,from:"Fishlea",to:"Pantry",cargo:["Fish"],collection:{trader:"Eli Bleakworth",minimums:[10]}},
      {name:"Finch",type:"Schooner",doing:TRADE,from:"Fishlea",to:"Pantry",cargo:["Wool"]}]});
  if(hasKind(legOf(b,"Fishlea","Pantry"),"covered")) fail("all arrivals at a collection hub are distribution stock");
  ok("hub stock needs no current onward delivery");
}

// --- the destination makes its own now --------------------------------------
//
// Fishlea sends Fish to Pantry, which has a Fishery of its own (+2, using
// none). Its own production covers its own use with nothing imported, so the
// run has outlived itself.
{
  const b = board({
    isles: { Fishlea: ["Fishery"], Pantry: ["Fishery"] },
    links: [{ good: "Fish", from: "Fishlea", to: "Pantry" }],
    ships: [{ name: "Gull", type: "Schooner", doing: TRADE, from: "Fishlea", to: "Pantry", cargo: ["Fish"] }],
  });
  const leg = legOf(b, "Fishlea", "Pantry");
  if (!hasKind(leg, "covered")) fail(`Pantry makes its own Fish: ${JSON.stringify(kinds(leg))}`);
  ok("covered — a run into an island that now makes enough of its own");
}
{
  // The trap this must NOT fall into: applyTrade deliberately dumps a spare
  // surplus on an island with no tracked consumer at all (its own docs' cotton
  // -to-Cape-Trelawney case). Bayside makes no Wool and uses none, so its row
  // exists only because the route created it — local production is zero, and
  // zero is not "makes its own".
  const b = board({
    isles: { Woolwich: ["Sheep Farm"], Bayside: ["Fishery"] },
    links: [{ good: "Wool", from: "Woolwich", to: "Bayside" }],
    ships: [{ name: "Gull", type: "Schooner", doing: TRADE, from: "Woolwich", to: "Bayside", cargo: ["Wool"] }],
  });
  const leg = legOf(b, "Woolwich", "Bayside");
  if (hasKind(leg, "covered"))
    fail("a spare surplus landing where nothing tracked eats it is NOT a stale route");
  if (leg && !near(leg.goods[0].tpm, 2)) fail(`the 2 t/min still shows: ${leg && leg.goods[0].tpm}`);
  ok("covered — an untracked consumer at the far end is left alone");
}
{
  // Nor is a relay: Middle makes its own Fish AND passes some on, so it is a
  // link in a chain, not a dead end.
  const b = board({
    isles: { Fishlea: ["Fishery"], Middle: ["Fishery"], Far: ["Fishery", "Fishery"] },
    links: [
      { good: "Fish", from: "Fishlea", to: "Middle" },
      { good: "Fish", from: "Middle", to: "Far" },
    ],
    ships: [
      { name: "Gull", type: "Schooner", doing: TRADE, from: "Fishlea", to: "Middle", cargo: ["Fish"] },
      { name: "Tern", type: "Schooner", doing: TRADE, from: "Middle", to: "Far", cargo: ["Fish"] },
    ],
  });
  if (hasKind(legOf(b, "Fishlea", "Middle"), "covered"))
    fail("an island that re-exports is a relay, not a stale destination");
  ok("covered — a relay island is not mistaken for a run that outlived itself");
}

// --- on the run, but not moving ----------------------------------------------
//
// Manola's 2 Sugar Cane Plantations (+4) feed its 2 Rum Distilleries (−4)
// exactly, so there is no Sugar Cane spare. The route carries it anyway — a
// slot spent on nothing, and in a 2-slot Schooner already carrying Cotton and
// Rum it is precisely the good to drop.
{
  const b = board({
    isles: {
      Manola: ["Sugar Cane Plantation", "Sugar Cane Plantation", "Rum Distillery", "Rum Distillery"],
      Crown: ["Fishery"],
    },
    ships: [
      {
        name: "Albatross",
        type: "Schooner",
        doing: TRADE,
        from: "Manola",
        to: "Crown",
        cargo: ["Rum", "Sugar Cane"],
      },
    ],
  });
  const leg = legOf(b, "Manola", "Crown");
  const note = leg && leg.notes.find((n) => n.kind === "empty");
  if (!note) fail(`Sugar Cane has nothing spare to send: ${JSON.stringify(kinds(leg))}`);
  else if (!note.text.includes("Sugar Cane") || note.text.includes("Rum"))
    fail(`only the stuck good should be named: ${note.text}`);
  const cane = leg && leg.goods.find((g) => g.good === "Sugar Cane");
  if (!cane || cane.tpm !== 0) fail(`the run shows it at 0 t/min: ${JSON.stringify(cane)}`);
  ok("empty — a good on a run with nothing spare at the source to send");
}
{
  // One note however many goods are stuck: early on, a lot of runs are set up
  // before the production is, and that should read as a line not a wall.
  //
  // Every chain on Manola is consumed to the last ton — Wood 4−4, Wool 2−2,
  // Potatoes 2−2 — so all three goods it ships are pinned at zero.
  const b = board({
    isles: {
      Manola: [
        "Lumberjack's Hut",
        "Sawmill",
        "Sheep Farm",
        "Framework Knitters",
        "Potato Farm",
        "Schnapps Distillery",
      ],
      Crown: ["Fishery"],
    },
    ships: [
      { name: "Albatross", type: "Cargo Ship", doing: TRADE, from: "Manola", to: "Crown", cargo: ["Wood", "Wool", "Potatoes"] },
    ],
  });
  const leg = legOf(b, "Manola", "Crown");
  const stuck = leg ? leg.notes.filter((n) => n.kind === "empty") : [];
  if (stuck.length !== 1) fail(`three stuck goods is ONE note, got ${stuck.length}`);
  ok("empty — one line per run, not one per good");
}
{
  // A leg out of an island you don't hold has no ledger to ask, so there is no
  // figure — and "no figure" must not be read as zero.
  const b = board({
    isles: { Crown: ["Fishery"] },
    islands: ["Crown"],
    ships: [
      { name: "Albatross", type: "Schooner", doing: TRADE, from: "Old Nate's", to: "Crown", cargo: ["Rum"] },
    ],
  });
  const leg = legOf(b, "Old Nate's", "Crown");
  if (leg && leg.notes.some((n) => n.kind === "empty"))
    fail("an unmeasurable leg is not a leg measured at zero");
  if (leg && leg.goods[0].tpm !== undefined) fail("no ledger means no figure");
  ok("empty — an island you don't hold has no figure, which is not a zero");
}

// --- enough hull for the job? (build 135) ------------------------------------
//
// A lap delivers one full hold: slots x 50 t. So a 4-slot Clipper lapping in
// 5 minutes moves 4 x 50 / 5 = 40 t/min, against the 4 t/min of Wood this run
// has to shift — comfortable, and nothing to say.
{
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"], Millport: ["Sawmill"] },
    links: [{ good: "Wood", from: "Woodhaven", to: "Millport" }],
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"], rt: 5 },
    ],
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  if (!leg || !near(leg.needed, 4)) fail(`the run has to shift 4 t/min, got ${leg && leg.needed}`);
  if (!near(leg.capacity, 40)) fail(`4 slots x 50 t / 5 min = 40 t/min, got ${leg.capacity}`);
  if (!near(leg.ships[0].moves, 40)) fail(`the hull's own figure: ${leg.ships[0].moves}`);
  if (leg.untimed.length) fail(`the hull IS timed: ${JSON.stringify(leg.untimed)}`);
  if (hasKind(leg, "short")) fail("40 t/min of hull against 4 t/min of cargo is not short");
  ok("capacity — a timed Clipper moves 40 t/min, ten times what the run needs");
}
{
  // The same run with a 60-minute lap: 4 x 50 / 60 = 3.33 t/min against 4, so
  // it is 0.67 short, and one more Clipper (another 3.33) covers it.
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"], Millport: ["Sawmill"] },
    links: [{ good: "Wood", from: "Woodhaven", to: "Millport" }],
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"], rt: 60 },
    ],
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  const note = leg && leg.notes.find((n) => n.kind === "short");
  if (!note) fail(`3.33 t/min of hull against 4 t/min of cargo is short: ${JSON.stringify(kinds(leg))}`);
  else if (note.text !== "Demand not met. Add a second ship or more slots.")
    fail(`unexpected shortfall summary: ${note.text}`);
  else if (!note.detail?.includes("0.67 t/min short") || !note.detail.includes("1 more Clipper"))
    fail(`the note should say how short and what would fix it: ${note.text}`);
  ok("capacity — a slow lap is called short, and priced in more hulls");
}
{
  // Two hulls on the run, only one timed: capacity is then a FLOOR, not the
  // answer, so nothing is called short — the untimed hull is reported instead.
  // (A 60-minute Clipper alone would be short; the Kestrel might well cover it.)
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"], Millport: ["Sawmill"] },
    links: [{ good: "Wood", from: "Woodhaven", to: "Millport" }],
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"], rt: 60 },
      { name: "Kestrel", type: "Schooner", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"] },
    ],
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  if (hasKind(leg, "short")) fail("a part-timed run must not be called short");
  if (leg.untimed.join() !== "Kestrel") fail(`the untimed hull is named: ${JSON.stringify(leg.untimed)}`);
  ok("capacity — a run with an untimed hull is never called short, just unfinished");
}
{
  // A timed hull we have no slot count for can't be sized either.
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"], Millport: ["Sawmill"] },
    links: [{ good: "Wood", from: "Woodhaven", to: "Millport" }],
    ships: [
      { name: "Nimbus", type: "Airship", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"], rt: 2 },
    ],
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  if (leg.capacity !== 0 || leg.untimed.join() !== "Nimbus")
    fail(`a timed hull of unknown size is still unsized: ${JSON.stringify(leg)}`);
  if (hasKind(leg, "short")) fail("an unsized hull must not produce a verdict");
  ok("capacity — a lap time is no use without a hull size");
}
{
  // A game with no tons-per-slot (every game but 1800 today) does no capacity
  // maths at all rather than borrowing 1800's 50.
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"], Millport: ["Sawmill"] },
    links: [{ good: "Wood", from: "Woodhaven", to: "Millport" }],
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"], rt: 60 },
    ],
    // null, not undefined — a destructuring default would put 50 back.
    slotTons: null,
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  if (leg.capacity !== 0 || hasKind(leg, "short"))
    fail(`no tons-per-slot means no sizing: ${JSON.stringify(leg.notes)}`);
  ok("capacity — a game with no tons-per-slot is left out of the maths");
}

// --- an end of the leg that isn't yours --------------------------------------
{
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"] },
    islands: ["Woodhaven"],
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Old Nate's", cargo: ["Wood"] },
    ],
  });
  const leg = legOf(b, "Woodhaven", "Old Nate's");
  if (!hasKind(leg, "orphan")) fail(`a leg to a non-island should say so: ${JSON.stringify(kinds(leg))}`);
  else if (!leg.notes.find((n) => n.kind === "orphan").text.includes("Old Nate's"))
    fail("the note should name the end that isn't yours");
  ok("orphan — a run to somewhere that isn't on your island list");
}

// --- traders that haven't said what, or where --------------------------------
{
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"], Millport: ["Sawmill"] },
    ships: [
      { name: "Drifter", type: "Schooner", doing: TRADE },
      { name: "Mute", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Millport" },
      // A warship with no route is not a broken trade run.
      { name: "Bulldog", type: "Gunboat", doing: "Patrol" },
    ],
  });
  if (!b.loose.some((n) => n.kind === "no-route" && n.text.includes("Drifter")))
    fail(`a trader with no from/to should be listed: ${JSON.stringify(b.loose)}`);
  if (b.loose.some((n) => n.text.includes("Bulldog")))
    fail("a patrolling gunboat is not a half-finished trade route");
  if (!hasKind(legOf(b, "Woodhaven", "Millport"), "no-cargo"))
    fail("a trader with a route but no cargo should be flagged on its leg");
  ok("half-finished traders — no route, and no cargo, each said once");
}

// --- a sunk trader is a wreck, not a missing hull ----------------------------
{
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"], Millport: ["Sawmill"] },
    links: [{ good: "Wood", from: "Woodhaven", to: "Millport" }],
    ships: [
      { name: "Pelican", type: "Clipper", doing: "Destroyed", from: "Woodhaven", to: "Millport", cargo: ["Wood"] },
    ],
  });
  const leg = legOf(b, "Woodhaven", "Millport");
  if (leg && leg.ships.length) fail("a destroyed ship is off the fleet and off the board");
  if (!hasKind(leg, "no-ship")) fail("losing the carrier leaves the link uncarried — say so");
  ok("wrecks — a sunk trader stops counting as the hull on its run");
}

// --- names typed three different ways ----------------------------------------
//
// Islands, links and ship routes are all free text, so the same island gets
// typed with different casing and spacing. One leg, not three.
{
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut"], Millport: ["Sawmill"] },
    links: [{ good: "Wood", from: "woodhaven", to: " MILLPORT " }],
    ships: [
      { name: "Pelican", type: "clipper", doing: TRADE, from: "Woodhaven ", to: "millport", cargo: [" wood "] },
    ],
  });
  if (b.legs.length !== 1) fail(`case and spacing must not split a leg: ${JSON.stringify(b.legs.map((l) => [l.from, l.to]))}`);
  const leg = b.legs[0];
  if (leg.from !== "Woodhaven" || leg.to !== "Millport")
    fail(`the island list's spelling should win: ${leg.from} → ${leg.to}`);
  if (leg.goods.length !== 1) fail(`" wood " and "Wood" are one good: ${JSON.stringify(leg.goods)}`);
  if (leg.ships[0].holds !== 4) fail("a lower-cased type should still find its hold size");
  if (leg.notes.length) fail(`nothing is wrong with this run: ${JSON.stringify(kinds(leg))}`);
  ok("names — case and spacing across islands, goods and hull types all fold together");
}

// --- direction is part of the leg --------------------------------------------
{
  const b = board({
    isles: { Woodhaven: ["Lumberjack's Hut", "Sheep Farm"], Millport: ["Sawmill", "Framework Knitters"] },
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Woodhaven", to: "Millport", cargo: ["Wood"] },
      { name: "Kestrel", type: "Clipper", doing: TRADE, from: "Millport", to: "Woodhaven", cargo: ["Timber"] },
    ],
  });
  if (b.legs.length !== 2) fail(`out and back are two runs: ${b.legs.length}`);
  ok("direction — A→B and B→A are separate runs");
}

// --- problems first ----------------------------------------------------------
//
// The board is read top-down when you've lost the thread, so a run with a
// fault outranks one with only an idea, which outranks a run that is fine —
// whatever the islands are called.
{
  const b = board({
    isles: {
      Abbey: ["Lumberjack's Hut"],
      Bell: ["Sawmill"],
      Crown: ["Lumberjack's Hut", "Sheep Farm"],
      Dock: ["Sawmill", "Framework Knitters"],
      Ember: ["Fishery"],
      Forge: ["Fishery"],
    },
    // Abbey → Bell is clean. Crown → Dock has two hulls that would fit in one.
    // Ember → Forge sends Fish to an island that makes its own.
    links: [{ good: "Fish", from: "Ember", to: "Forge" }],
    ships: [
      { name: "Pelican", type: "Clipper", doing: TRADE, from: "Abbey", to: "Bell", cargo: ["Wood"] },
      { name: "Kestrel", type: "Clipper", doing: TRADE, from: "Crown", to: "Dock", cargo: ["Wood"] },
      { name: "Tern", type: "Schooner", doing: TRADE, from: "Crown", to: "Dock", cargo: ["Wool"] },
      { name: "Gull", type: "Schooner", doing: TRADE, from: "Ember", to: "Forge", cargo: ["Fish"] },
    ],
  });
  const order = b.legs.map((l) => `${l.from}→${l.to}`);
  if (order[0] !== "Ember→Forge") fail(`the faulty run comes first, got ${JSON.stringify(order)}`);
  if (order[1] !== "Crown→Dock") fail(`the run with an idea comes next, got ${JSON.stringify(order)}`);
  if (order[2] !== "Abbey→Bell") fail(`the clean run goes last, got ${JSON.stringify(order)}`);
  ok("order — faults, then ideas, then the runs that are simply fine");
}

// --- an empty fleet says nothing at all --------------------------------------
{
  const b = board({ isles: { Woodhaven: ["Lumberjack's Hut"] } });
  if (b.legs.length || b.loose.length || b.issues || b.ideas)
    fail(`no links and no ships is an empty board: ${JSON.stringify(b)}`);
  ok("empty — no links and no ships means no board");
}

// 4 Wood + 2 Wool over 5 min = 30/200 t, but two separate slots.
// On a Schooner the first slot fills after 50/4 = 12:30, not 100/6.
{
  const isles = { A: ["Lumberjack's Hut", "Sheep Farm"], B: ["Sawmill", "Framework Knitters"] };
  const ship = { name: "Big", type: "Clipper", from: "A", to: "B", cargo: ["Wood", "Wool"], rt: 5 };
  const idle = { name: "Spare", type: "Schooner", doing: "Idle" };
  const leg = (current, spare, opts = {}) => board({ isles, ships: [current, spare], ...opts }).legs[0];
  const run = leg(ship, idle);
  const load = run.ships[0].load;
  if (load?.tons !== 30 || load.slots !== 2 || load.percent !== 15) fail("mixed load by weight and slots");
  const swap = run.notes.find(n => n.kind === "swap");
  if (!swap?.idea || !/Spare.*12:30.*160 gold/.test(swap.text)) fail("slot-limited replacement time and upkeep");
  const wood = leg({...ship, cargo: ["Wood"]}, idle);
  if (!wood.notes.some(n => n.text.includes("25:00"))) fail("both slots can carry wood");
  for (const unsafe of [{doing: "Patrol"}, {rt: 4}, {from: "B"}, {a7sRoute: "Loop"}, {cargo: ["Fish"]}])
    if (hasKind(leg(ship, {...idle, ...unsafe}), "swap")) fail("never poach an assigned ship");
  if (hasKind(leg({...ship, rt: 13}, idle), "swap") ||
      hasKind(leg(ship, idle, { upkeeps: null }), "swap") ||
      hasKind(leg({...ship, cargo: ["Wood", "Unknown"]}, idle), "swap") ||
      leg({...ship, rt: undefined}, idle).ships[0].load ||
      leg(ship, {...ship, name: "Twin"}).ships.some(s => s.load)) fail("avoid speculative loads and swaps");
  ok("efficiency — separate slots, spare ships, lap limits and missing data");
}

// 8 Wood + 2 Wool over 10 minutes is 100 t, but 80 + 20 occupy three slots.
{
  const { shippingPlan, lapMinutes, routeInstructions } = require("./build/shipping.js");
  const isles = { A: ["Lumberjack's Hut", "Lumberjack's Hut", "Sheep Farm"],
    B: ["Sawmill", "Sawmill", "Framework Knitters"], Hub: [] };
  const ship = { name: "Tiny", type: "Schooner", from: "A", to: "B", cargo: ["Wood","Wool"], rt: 10 };
  const active = board({ isles, ships: [ship] });
  if (!hasKind(active.legs[0], "short")) fail("separate goods need three slots despite nominal capacity");
  const pair = board({ isles, ships: [ship, { ...ship, name: "Second", cargo: ["Wool"] }] });
  if (hasKind(pair.legs[0], "merge")) fail("two slots cannot cover 80 Wood + 20 Wool");
  const ledgers = settle(isles, []);
  const input = { board: board({isles}), suggestions: L.suggestTrades(ledgers, []), ledgers,
    fleet: [{ name: "Spare", type: "Clipper", doing: "Idle" }, { name: "Busy", type: "Cargo Ship", doing: "Escort" }],
    holds: HOLDS, upkeep: UPKEEP, tons: 50, hub: "", estimates: {}, extraType: "Schooner" };
  const direct = shippingPlan(input).plans[0];
  if (!direct.needsEstimate || direct.loads.length || lapMinutes("4:30") !== 4.5) fail("wait for valid lap");
  input.estimates[direct.id] = "10";
  const load = shippingPlan(input).plans[0].loads[0];
  if (load.name !== "Spare" || load.used !== 3 || !load.cargo.some(g => g.tons === 80 && g.slots === 2))
    fail("match idle ship to mixed cargo");
  // Three slots over ten minutes. Two Schooners cost 30 vs 175 for
  // one Clipper. A single Schooner must never be counted twice.
  const cheap = [{name:"One",type:"Schooner"}, {name:"Two",type:"Schooner"}];
  const fleet = [...input.fleet, ...cheap];
  const plan = patch => shippingPlan({...input, fleet, ...patch}).plans[0];
  const efficient = plan({});
  if (efficient.loads.map(l=>l.name).join() !== "One,Two" || efficient.upkeepPerMinute !== 30 ||
      efficient.loads.reduce((sum,l)=>sum+l.used,0) !== 3) fail("minimum upkeep for mixed cargo");
  if (plan({fleet:fleet.slice(0,-1)}).upkeepPerMinute !== 175) fail("no duplicate hulls");
  if (plan({upkeep:{...UPKEEP, Clipper:30}}).loads.length !== 1) fail("fewer ships break cost ties");
  if (plan({upkeep:{...UPKEEP, Schooner:0}}).upkeepPerMinute !== 0) fail("zero upkeep is known");
  if (plan({upkeep:{}}).upkeepPerMinute !== undefined || plan({upkeep:{}}).loads.length !== 1)
    fail("unknown prices use hull count without quoting cost");
  const assignedFleet = fleet.filter(s=>s.name!=="Busy").map(s=>({...ship,...s}));
  const assignedRun = plan({board:board({isles,ships:assignedFleet}), suggestions:[], fleet:assignedFleet});
  if (assignedRun.upkeepPerMinute !== 30 || assignedRun.loads.some(l=>l.kind !== "assigned"))
    fail("optimize measured assigned ships too");
  for (const unsafe of [{rt:4}, {observed:{}}, {a7sRoute:"Loop"}, {via:["Hub"]}, {laps:[4]}])
    if (plan({fleet:[...input.fleet, cheap[0], {...cheap[1],...unsafe}]}).upkeepPerMinute !== 175)
      fail("a recorded route or timing excludes a spare");
  const sized = shippingPlan(input).plans;
  const guide = routeInstructions(sized[0],sized,ledgers,50);
  if (guide.loads[0].slots.map(c=>c.tons).join()!=="50,30,20" ||
      guide.goods.find(g=>g.good==="Wood").destination.keep!==80)
    fail("split cargo without mixing slot contents and cover local demand");
  const big = shippingPlan({...input, fleet:[], suggestions:[{from:"A",to:"B",good:"Wood",tpm:23}]}).plans;
  const multi = routeInstructions(big[0],big,{ A:[{name:"Wood",used:26,dockOut:1,exp:[{tpm:23}]}] },50);
  if (multi.ships!==3 || multi.spacing!==10/3 || multi.loads[0].count!==2 || multi.loads[1].slots[0].tons!==30 ||
      multi.goods[0].source.keep!==20) fail("stagger equal laps and exclude forwarded cargo from reserves");
  const slower = { ...sized[0], loads: [{...load,minutes:15}] };
  if (routeInstructions(sized[0],[...sized,slower],ledgers,50).goods.find(g=>g.good==="Wood").destination.keep!==120 ||
      routeInstructions(sized[0],sized,ledgers,50,0).goods.some(g=>g.destination.keep))
    fail("use the longest shared interval and allow zero reserve");
  input.hub = "Hub";
  for (const p of shippingPlan(input).plans) input.estimates[p.id] = "10";
  const via = shippingPlan(input);
  const loads = via.plans.flatMap(p => p.loads);
  if (via.plans.length !== 2 || via.missing.length || loads.filter(l => l.kind === "idle").length !== 1 ||
      loads.filter(l => l.kind === "extra").length !== 2 || loads.some(l => l.used > l.holds || l.name === "Busy"))
    fail("hub needs two legs, each idle ship can serve only one");
  const hubLeg = via.plans.find(p=>p.from==="Hub");
  if (routeInstructions(hubLeg,via.plans,ledgers,50).goods.some(g=>g.source.keep))
    fail("a transfer hub has no local use for transiting cargo");
  const timed = shippingPlan({...input, board: active, suggestions: [], estimates: {[direct.id]: "20"}});
  if (timed.plans[0].loads[0].minutes !== 10) fail("measured times override estimates");
  const both = [...input.suggestions,{from:"B",to:"A",good:"Fish",tpm:6},{from:"B",to:"A",good:"Beer",tpm:1}];
  const round = shippingPlan({...input,hub:"",suggestions:both});
  const trip = round.plans[0];
  const instructions = routeInstructions(trip,round.plans,ledgers,50);
  if (round.plans.length!==1 || trip.loads.length!==1 || trip.loads[0].name!=="Spare" ||
      trip.loads[0].used!==3 || trip.loads[0].returnUsed!==3 ||
      instructions.loads[0].returnSlots.map(x=>x.tons).join()!=="50,10,10")
    fail("reuse the same clipper and its three slots after unloading");
  const withStop = shippingPlan({...input,hub:"",central:"A",suggestions:[...both].reverse(),
    setups:{A:{traderStops:[{to:"B",trader:"ketema"}]}}}).plans;
  const sale = routeInstructions(withStop[0],withStop,ledgers,50);
  if (withStop[0].from!=="A" || sale.trader?.id!=="ketema" || sale.ships!==2 ||
      sale.loads[0].saleSlots.map(c=>c.good).join()!=="Wood,Wood,Wool" ||
      sale.loads[0].returnSlots[0]?.slot!==4 || sale.loads[1].saleSlots.length ||
      sale.loads.some(l=>l.used+l.returnUsed>l.holds) ||
      sale.loads.flatMap(l=>l.returnSlots).reduce((n,c)=>n+c.tons,0)!==70)
    fail("a trader protects all return slots even when feeder cargo was entered first");
  const overlap=shippingPlan({...input,hub:"",suggestions:[
    {from:"A",to:"B",good:"Wood",tpm:1},{from:"B",to:"A",good:"Wood",tpm:1}],
    setups:{A:{traderStops:[{to:"B",trader:"archie"}]}}}).plans;
  if (routeInstructions(overlap[0],overlap,ledgers,50).loads[0].saleSlots.length)
    fail("do not sell a good also collected for home");
  const heavy = shippingPlan({...input,hub:"",fleet:[],suggestions:[
    {from:"A",to:"B",good:"Wood",tpm:23},{from:"B",to:"A",good:"Fish",tpm:31}]});
  const trips = heavy.plans[0].loads;
  if (trips.reduce((n,l)=>n+l.count,0)!==4 || trips[0].count!==2 ||
      trips.reduce((n,l)=>n+l.count*l.returnCargo.reduce((a,c)=>a+c.tons,0),0)!==310 ||
      trips[2].used!==0 || trips[2].returnUsed!==1)
    fail("larger return determines fleet and grouped loads preserve tonnage");
  const assigned = shippingPlan({...input,hub:"",board:active,suggestions:[{from:"B",to:"A",good:"Fish",tpm:2}]});
  if (assigned.plans[0].loads[0].returnCargo[0]?.tons!==20 ||
      assigned.plans[0].loads[0].name!=="Spare" || assigned.plans[0].upkeepPerMinute !== 175)
    fail("one idle Clipper covers both directions for 15 less than keeping Tiny too");

  // High-volume B needs only two slots at 5 min. The slower 20-minute
  // C run needs four. Giving the only idle Clipper to B costs an extra
  // Schooner on C. The idle Schooner covers B on its own.
  const compete = { ...input, hub:"", board:board({isles}), estimates:{
    '["a","b"]':"5", '["a","c"]':"20" },
    suggestions:[{from:"A",to:"B",good:"Wood",tpm:16},{from:"A",to:"C",good:"Wood",tpm:9}],
    fleet:[...input.fleet, cheap[0]], upkeep:{...UPKEEP,Clipper:0} };
  const global = shippingPlan(compete);
  if (global.plans.map(p=>p.loads.map(l=>l.name).join()).join() !== "One,Spare" || global.limited)
    fail("reserve the large hull for the slower route even when it costs less");
  const reverse = shippingPlan({...compete,suggestions:[...compete.suggestions].reverse()});
  if (JSON.stringify(global.plans)!==JSON.stringify(reverse.plans)) fail("flow order cannot pick the winner");

  // 80 Wood + 20 Wool fit a 10-minute Schooner only with a third
  // slot. A slower 12-minute Clipper holds both and costs less than
  // the pair. At six minutes the Schooner can carry 48+12 on its own.
  const mixed = (ships,patch={}) => shippingPlan({...input,hub:"",suggestions:[],fleet:[],
    board:board({isles,ships}), estimates:{}, ...patch}).plans[0];
  const clipper = {...ship,name:"Large",type:"Clipper",rt:12};
  const slowerOnly = mixed([ship,clipper]);
  if (slowerOnly.loads.length!==1 || slowerOnly.loads[0].name!=="Large" || slowerOnly.upkeepPerMinute!==175)
    fail("a slower ship may cover the entire run");
  const cheaper = mixed([{...ship,rt:6},{...clipper,rt:4}]);
  if (cheaper.loads.length!==1 || cheaper.loads[0].name!=="Tiny" || cheaper.upkeepPerMinute!==15)
    fail("compare different measured speeds by actual upkeep");

  // Keep the cheaper measured Schooner on A-B. Its spare Clipper
  // can serve A-C at the new estimate of 20 min, never its old 4 min.
  const directFleet = [{...ship,rt:6},{...clipper,rt:4}];
  const move = fleet => shippingPlan({...input,hub:"",fleet,board:board({isles,ships:fleet}),
    estimates:{'["a","c"]':"20"},suggestions:[{from:"A",to:"C",good:"Wood",tpm:9}]}).plans;
  const moved = move(directFleet);
  const transfer = moved.find(p=>p.to==="C").loads[0];
  if (transfer.kind!=="transfer" || transfer.name!=="Large" || transfer.minutes!==20 ||
      transfer.used!==4 || moved.find(p=>p.to==="B").loads.length!==1)
    fail("reuse only a released hull and size it at the receiving route's estimate");
  if (move([directFleet[0],{...directFleet[1],a7sRoute:"Loop"}]).some(p=>p.loads.some(l=>l.kind==="transfer")))
    fail("imported ships must never move to a new run");

  // A slow slot carries 2 t/min, a fast slot 5. For 6 and 5 t/min,
  // use the two fast slots for different goods, leaving 1 for the slow one.
  const {optimizeFleet} = require("./build/fleetOptimizer.js");
  const split = optimizeFleet([{rates:[6,5],split:2,assigned:[
    {name:"Fast",type:"Schooner",holds:2,minutes:10,cost:15},
    {name:"Slow",type:"Gunboat",holds:1,minutes:25,cost:25}]}],[],50,2);
  if (split.assignments[0].assigned.map(p=>p.slots.join()).join("|") !== "1,1|1,0")
    fail("mixed speeds need per-good allocation across hulls");
  ok("fleet optimization — competing routes, different speeds and mixed slot packing");
  ok("cargo planner — mixed loads, direct and hub, named idle ships, measured times");
}

{
  const isles = { Home:["Fishery"] };
  const sale = (to, cargo=["Fish"]) => ({name:"Seller",type:"Schooner",doing:TRADE,from:"Home",to,cargo});
  for (const [to, name] of [[" el PUERTO ","Isabel Sarmento"],["High Clarence Hall","Sir Archibald Blake"],
    ["Wormways Prison","Eli Bleakworth"],["Emporium Exotique","Madame Kahina"],
    ["Emperor Ketema","Emperor Ketema"],["Old Nate","Old Nate"],["Isabel Sarmento","Isabel Sarmento"]]) {
    const leg=board({isles,ships:[sale(to)]}).legs[0];
    if (leg.directSale!==name || leg.notes.length || leg.goods[0].tpm!==undefined) fail("sale to "+to);
  }
  const {shippingPlan}=require("./build/shipping.js");
  const planSale=to=>{
    const fleet=[sale(to,["Beer","Weapons"])];
    return shippingPlan({board:board({isles,ships:fleet}),fleet,holds:HOLDS,tons:50,
      suggestions:[],ledgers:{Home:[]},estimates:{},extraType:"Schooner",hub:""}).plans;
  };
  if (planSale("El Puerto").length) fail("direct surplus sale requested production estimates");
  if (planSale("El Puertoo")[0]?.unknown.length!==2) fail("unrecognised destinations still need checking");
  const owned=board({isles:{...isles,"El Puerto":[]},ships:[sale("El Puerto")]}).legs[0];
  if (owned.directSale || owned.goods[0].tpm!==2) fail("owned island wins over trader");
  for (const [ship,kind] of [[sale("El Puertoo"),"orphan"],[sale("El Puerto",[]),"no-cargo"],
    [sale("El Puerto",["Fish","Wood","Beer"]),"overloaded"]])
    if (!board({isles,ships:[ship]}).legs[0].notes.some(n=>n.kind===kind)) fail("missing "+kind);
}
if (failures) {
  console.error(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall route-board checks passed");
