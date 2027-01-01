// The Anno 1800 island ledger (src/lib/ledger.ts) — the Tracker's inventory.
//
// The engine has tests/legacy.html to check itself against; the ledger has no
// such reference, because it answers questions the legacy app never asked:
// which buildings a given island can even have, and how many to build when a
// chain runs short. This pins the parts that are NOT derivable from data.json:
// the hacienda modules (Seeds of Change), the Charcoal Kiln's three regions,
// and the region a shortfall is priced in.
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
  // --jsx: ledger imports the CheckItem type from store.tsx. The import is
  // erased, but tsc still resolves the file.
  `npx tsc src/lib/ledger.ts --outDir tests/build --rootDir src/lib ` +
    `--module commonjs --target es2020 --resolveJsonModule --esModuleInterop ` +
    `--skipLibCheck --jsx react-jsx`,
  { cwd: root, stdio: "pipe" }
);
fs.mkdirSync(build, { recursive: true });
for (const f of ["data.json", "data-117.json"])
  fs.copyFileSync(path.join(root, "src/lib", f), path.join(build, f));
const L = require("./build/ledger.js");

const OW = 1;
const NW = 2;
const AR = 4;
const EN = 5;
const rows = (items, region) => L.islandLedger(items, "anno1800", region);

// A seed can be fitted before the first farm. The normal, quality and
// hybrid variants have 85%, 100% and 125% of one standard farm's output.
{
  const S = require("./build/seeds.js");
  const variants = [...S.seeds.values()].filter(s => [85,100,125].includes(s.percent));
  if (variants.length !== 39) fail("expected all 13 crops in three seed grades");
  for (const seed of variants) {
    const percent = seed.name.startsWith("Hybrid ") ? 125 : seed.name.startsWith("Quality ") ? 100 : 85;
    for (const t of seed.targets) {
      const base = L.lineBase(t);
      const line = { t, done:true };
      const mod = S.resizedProductivity(line,1,[seed.name]);
      if (!base || !mod || Math.abs(L.lineOut({...line, productivity:mod}) - base*percent/100)>1e-9)
        fail(seed.name + " failed on " + t);
    }
  }
  const demand = [{name:"Red Peppers",net:-2,used:2,produced:0}];
  for (const [name, count] of [["Red Pepper Seeds",5],["Quality Red Pepper Seeds",4],["Hybrid Red Pepper Seeds",4]]) {
    const steps = L.constructionSteps(demand,"anno1800",OW,[],undefined,undefined,undefined,undefined,[],S.newFarmSeeds([],[name]));
    if (steps[0]?.count !== count) fail(name + " gave " + JSON.stringify(steps));
  }
  const partial = {t:"Red Pepper Farm",done:true,n:2,productivity:{specialist:"Red Pepper Seeds",percent:85,covered:1}};
  if (S.resizedProductivity(partial,3).covered !== 1 || S.newFarmSeeds([partial]).size ||
    Math.abs(L.lineOut(partial)-0.925)>1e-9) fail("partial seed coverage must stay limited");
  const farm = { ...partial, productivity:{ ...partial.productivity, covered:2 } };
  const tu = ["Wood Ash","Red Pepper Seeds"];
  const crops = [farm,{ t:"Potato Farm",done:true },{ t:"Cattle Farm",done:true }];
  const ledger = (lines, items) => L.islandLedger(lines,"anno1800",OW,undefined,undefined,undefined,undefined,{tu:items});
  const pepper = lines => ledger(lines,tu).find(r=>r.name==="Red Peppers").produced;
  const covered = k => ({...farm,productivity:{...farm.productivity,ashCovered:k}});
  if (Math.abs(pepper(crops)-1.15)>1e-9 || pepper([covered(1)])!==1 || pepper([covered(0)])!==0.85 ||
      S.newFarmSeeds(crops,tu).get("red pepper farm").percent!==115)
    fail("Wood Ash stacks only over covered seeds");
  for (const row of ledger(crops,tu).filter(r=>r.name!=="Red Peppers"))
    if (row.produced!==ledger(crops,[]).find(r=>r.name===row.name).produced) fail("unrelated "+row.name);
  const potato = {t:"Potato Farm",done:true,productivity:{specialist:"Potato Sprouts",percent:85,covered:1}};
  if (pepper([farm,potato])!==0.85 || Math.abs(pepper([covered(2),potato])-1.15)>1e-9)
    fail("pooled Wood Ash needs explicit coverage for multiple seeded lines");
  ok("seeded farm yields, new farm counts and partial coverage");
}

// --- switched-off lines (build 129): paused = invisible to the ledger -------
{
  const off = rows([{ t: "Sawmill", done: true, off: true }], 1);
  if (off.length) fail(`an off Sawmill should ledger nothing, got ${off.length} rows`);
  else ok("off line — a paused Sawmill makes and uses nothing");
  const mix = rows(
    [
      { t: "Lumberjack's Hut", done: true },
      { t: "Sawmill", done: true, off: true },
    ],
    1
  );
  const wood = mix.find((r) => r.name === "Wood");
  if (!wood || wood.used !== 0 || wood.produced <= 0)
    fail(`with the Sawmill off, Wood should be pure surplus: ${JSON.stringify(mix)}`);
  else ok("off line — the paused Sawmill stops eating the Hut's wood");
  const sil = rows([{ t: "Sheep Farm", done: true, s: 1, off: true }], 1);
  if (sil.length) fail("an off silo'd farm should not even eat feed");
  else ok("off line — pausing stops the silo feed too");
}
const row = (items, name, region) => rows(items, region).find((r) => r.name === name);
const near = (a, b) => Math.abs(a - b) < 1e-9;

// --- what each region offers ---------------------------------------------
// Availability is worked out from the good, which is right for most buildings
// and wrong for the two kinds below.
{
  const ow = L.buildingOptionsFor(OW);
  const nw = L.buildingOptionsFor(NW);
  const ar = L.buildingOptionsFor(AR);
  const en = L.buildingOptionsFor(EN);

  // A hacienda grows Old World crops in the New World — and only there.
  for (const b of ["Hacienda Potato Farm", "Hacienda Grain Farm", "Hacienda Spice Farm"]) {
    if (!nw.includes(b)) fail(`New World options missing ${b}`);
    if (ow.includes(b)) fail(`Old World options wrongly offer ${b}`);
  }
  // The plain farms stay put: you cannot build one on a New World island.
  for (const b of ["Potato Farm", "Grain Farm"])
    if (nw.includes(b)) fail(`New World options wrongly offer ${b} (hacienda only)`);
  if (!en.includes("Spice Farm")) fail("Enbesa options missing Spice Farm");
  if (!ow.includes("Potato Farm")) fail("Old World options missing Potato Farm");
  ok("hacienda farms are offered in the New World, and only there");

  // The kiln is Old World by its good, but is buildable in three regions.
  for (const [label, list] of [
    ["Old World", ow],
    ["New World", nw],
    ["Arctic", ar],
  ])
    if (!list.includes("Charcoal Kiln")) fail(`${label} options missing Charcoal Kiln`);
  if (nw.includes("Coal Mine")) fail("New World options wrongly offer Coal Mine");
  ok("Charcoal Kiln is offered in the Old World, New World and Arctic");
}

// --- hacienda rates and chains -------------------------------------------
// The farms match their non-hacienda twin ton for ton; the breweries don't.
{
  const potato = row([{ t: "Hacienda Potato Farm", done: true }], "Potatoes", NW);
  if (!potato || !near(potato.produced, 2))
    fail(`Hacienda Potato Farm should make 2 t/min, got ${JSON.stringify(potato)}`);

  // Hacienda schnapps: 60s a ton, against the Old World distillery's 30s.
  const hs = rows([{ t: "Hacienda Schnapps Distillery", done: true }], NW);
  const ow = rows([{ t: "Schnapps Distillery", done: true }], OW);
  if (!near(hs.find((r) => r.name === "Schnapps").produced, 1))
    fail("Hacienda Schnapps Distillery should make 1 t/min");
  if (!near(ow.find((r) => r.name === "Schnapps").produced, 2))
    fail("the Old World Schnapps Distillery should still make 2 t/min");
  if (!near(hs.find((r) => r.name === "Potatoes").used, 1))
    fail("Hacienda Schnapps Distillery should eat 1 t/min Potatoes");

  // Hacienda beer is brewed from Grain and Corn, not Hops and Malt.
  const beer = rows([{ t: "Hacienda Beer Brewery", done: true }], NW);
  const uses = (n) => beer.find((r) => r.name === n)?.used || 0;
  if (!near(beer.find((r) => r.name === "Beer").produced, 1))
    fail("Hacienda Beer Brewery should make 1 t/min Beer");
  if (!near(uses("Grain"), 1) || !near(uses("Corn"), 1))
    fail(`Hacienda Beer Brewery should eat 1 Grain + 1 Corn, got ${JSON.stringify(beer)}`);
  if (uses("Hops") || uses("Malt")) fail("Hacienda Beer Brewery should not eat Hops or Malt");
  ok("hacienda brewery rates and chains match the game, not their Old World twins");
}

// --- a shortfall is priced in the island's own region ---------------------
// The New World's Cattle Farm makes 1 t/min against the Old World's 0.5, so the
// same gap needs half as many — and the other building's name.
{
  // 6 Artisanal Kitchens eat 6 x 0.5 = 3 t/min of Beef.
  const kitchens = [{ t: "Artisanal Kitchen", n: 6, done: true }];
  const owFix = row(kitchens, "Beef", OW)?.fix;
  if (owFix?.building !== "Cattle Farm" || owFix.count !== 6)
    fail(`3 t/min of Beef short in the Old World needs 6x Cattle Farm, got ${JSON.stringify(owFix)}`);

  // A Tortilla Maker eats 2 t/min of Beef — two New World farms' worth.
  const nwFix = row([{ t: "Tortilla Maker", done: true }], "Beef", NW)?.fix;
  if (nwFix?.building !== "Cattle Farm (New World)" || nwFix.count !== 2)
    fail(`2 t/min of Beef short in the New World needs 2x Cattle Farm (New World), got ${JSON.stringify(nwFix)}`);

  // An island with no region tag keeps the old answer — the Old World's.
  const untagged = row([{ t: "Tortilla Maker", done: true }], "Beef")?.fix;
  if (untagged?.building !== "Cattle Farm" || untagged.count !== 4)
    fail(`an untagged island should fall back to the Old World farm, got ${JSON.stringify(untagged)}`);

  // Potatoes in the New World come by hacienda alone, so that is what a gap
  // there should ask for.
  const spuds = row([{ t: "Hacienda Schnapps Distillery", done: true }], "Potatoes", NW)?.fix;
  if (spuds?.building !== "Hacienda Potato Farm" || spuds.count !== 1)
    fail(`a New World Potatoes gap should name the hacienda farm, got ${JSON.stringify(spuds)}`);
  ok("shortfalls are sized and named for the island's own region");
}

// --- nothing else moved ---------------------------------------------------
{
  for (const t of ["Sanga Farm","Goat Farm"]) {
    const farm = {t,done:true,irrigated:1};
    if (L.lineOut(farm)!==2 || L.lineOut({...farm,n:3})!==4) fail(t+" irrigated coverage");
    if (!near(L.lineOut({...farm,s:1}),4) || rows([{...farm,s:1}],5).find(r=>r.name==="Teff")?.used!==0.2)
      fail(t+" irrigation stacks additively with silo and keeps feed unchanged");
    if (L.lineOut({...farm,productivity:{percent:130,specialist:"test",covered:1}})!==2.3 ||
        L.lineOut({...farm,s:1,productivity:{percent:200,covered:1}})!==2) fail(t+" productivity overlap");
    if (rows([{...farm,off:true}],5).length || rows([farm],5).some(r=>r.name==="Teff")) fail(t+" paused or unneeded feed");
  }
  const dry = {t:"Sheep Farm",done:true};
  if (L.lineOut({...dry,irrigated:1})!==L.lineOut(dry) || L.irrigationCapable("Goat Farm","anno117")) fail("irrigation leaked");
  const cattle = rows([{t:"Sanga Farm",done:true,irrigated:1},{t:"Dry-House",done:true}],5).find(r=>r.name==="Sanga Cattle");
  if (cattle?.used!==2 || cattle.net!==0) fail("irrigated Sanga Farm balances a Dry-House");
  ok("irrigated pasture coverage, feed and overrides");
}

// The ledger's existing behaviour, in one line each: a chain, the silo, power.
{
  const bakery = rows([{ t: "Bakery", done: true }], OW);
  if (!near(bakery.find((r) => r.name === "Bread").produced, 1))
    fail("a Bakery should still make 1 t/min Bread");
  if (!near(bakery.find((r) => r.name === "Flour").used, 1))
    fail("a Bakery should still eat 1 t/min Flour");
  if (!L.siloCapable("Cattle Farm") || L.siloCapable("Bakery"))
    fail("silo capability moved");
  // Power comes in two flavours since build 120: Old World electricity and
  // New World Rising fuel stations — the same ×2. Enbesa/Arctic take neither.
  if (L.powerKind("Bakery") !== "elec" || L.powerKind("Rum Distillery") !== "fuel")
    fail("power capability moved");
  // Farms never take power — silos, fertiliser and tractors are their boosts.
  for (const farm of ["Potato Farm", "Sheep Farm", "Caoutchouc Plantation", "Fishery", "Orchard: Jam", "Hacienda Hot Sauce Factory"])
    if (L.powerKind(farm)) fail(`${farm} should take no power (it's a farm)`);
  if (L.elecCapable("Brick Dry-House") || L.elecCapable("Whaling Station"))
    fail("Enbesa/Arctic buildings should take no power");
  // 2 Rum Distilleries, 1 fuelled: (2 + 1) × 2 = 6 t/min of Rum.
  const rum = rows([{ t: "Rum Distillery", n: 2, e: 1, done: true }], NW);
  if (!near(rum.find((r) => r.name === "Rum").produced, 6))
    fail("2 Rum Distilleries, 1 fuelled should make 6 t/min Rum");
  // 2 Sheep Farms, 1 silo'd: 2 + 4 × 4/3 = 22/3 t/min, and 0.2 t/min of Grain feed.
  const sheep = rows([{ t: "Sheep Farm", n: 2, s: 1, done: true }], OW);
  if (!near(sheep.find((r) => r.name === "Wool").produced, 22/3))
    fail("2 Sheep Farms, 1 silo'd should make 22/3 t/min Wool");
  if (!near(sheep.find((r) => r.name === "Grain").used, 0.2))
    fail("one silo should eat 0.2 t/min of Grain");
  ok("chains, silos, electricity and fuel stations behave");
}

// --- end products are flagged, intermediates are not ----------------------
// The UI dims `final` rows (pop goods, construction materials) so the rows
// that should balance to 0 stand out. Finality is the good's `isFinal` (it
// has a pop tier), carried through the region-merged display name.
{
  const soapChain = rows(
    [
      { t: "Rendering Works", n: 2, done: true },
      { t: "Soap Factory", n: 4, done: true },
    ],
    OW
  );
  if (soapChain.find((r) => r.name === "Soap")?.final !== true)
    fail("Soap (a pop need) should be flagged final");
  for (const g of ["Tallow", "Pigs"])
    if (soapChain.find((r) => r.name === g)?.final)
      fail(`${g} is a chain intermediate and should not be flagged final`);

  // Timber has a tier (construction material) even though residents never eat
  // it; Wood does not — that pair is the whole point of the flag.
  const timber = rows(
    [
      { t: "Sawmill", n: 3, done: true },
      { t: "Lumberjack's Hut", n: 3, done: true },
    ],
    OW
  );
  if (timber.find((r) => r.name === "Timber")?.final !== true)
    fail("Timber (construction material) should be flagged final");
  if (timber.find((r) => r.name === "Wood")?.final)
    fail("Wood should not be flagged final");

  // A final consumed as an input keeps its flag on a used-only row: a shampoo
  // plant with no local soap production still shows Soap as a (dimmed) final.
  const shampoo = L.islandLedger([{ t: "Chemical Plant: Shampoo", done: true }], "anno1800", OW);
  if (shampoo.find((r) => r.name === "Soap")?.final !== true)
    fail("Soap consumed as an input should still be flagged final");
  ok("end products are flagged final, chain intermediates are not");
}

// --- trade: goods actually move between ledgers ----------------------------
// A link transfers min(source surplus, destination deficit): the t/min lands
// in the destination's `produced` and the source's `used`, several importers
// split one surplus in flow order, and every shortfall is re-priced on what
// trade left uncovered.
{
  // 8 OW Cattle Farms make 4 t/min of Beef; 6 Artisanal Kitchens eat 3.
  const farms = [{ t: "Cattle Farm", n: 8, done: true }];
  const kitchen = [{ t: "Artisanal Kitchen", n: 6, done: true }];
  const beef = (ledgers, isle) => ledgers[isle].find((r) => r.name === "Beef");
  const mk = () => ({
    Pasture: rows(farms, OW),
    Kitchenia: rows(kitchen, OW),
    Snackville: rows(kitchen, OW),
  });
  const REG = { Pasture: OW, Kitchenia: OW, Snackville: OW };

  // One link: 3 needed, 4 spare → all 4 move (exported means gone). The
  // destination's need is met and the extra 1 t/min piles up there as stock.
  const one = mk();
  L.applyTrade(one, REG, [{ good: "Beef", from: "Pasture", to: "Kitchenia" }]);
  const src = beef(one, "Pasture");
  const dst = beef(one, "Kitchenia");
  if (!near(src.net, 0) || !near(src.used, 4))
    fail(`export should move the whole surplus off the source, got net ${src.net}`);
  if (!near(dst.net, 1) || !near(dst.produced, 4) || dst.fix)
    fail(`import should land 4 t/min on the destination and clear its fix`);
  if (src.exp?.[0]?.to !== "Kitchenia" || !near(src.exp[0].tpm, 4))
    fail(`export chip should carry the amount, got ${JSON.stringify(src.exp)}`);
  if (dst.imp?.[0]?.from !== "Pasture" || !near(dst.imp[0].tpm, 4))
    fail(`import chip should carry the amount, got ${JSON.stringify(dst.imp)}`);
  if (beef(one, "Snackville").fix?.count !== 6)
    fail("an unlinked island keeps its full shortfall");

  // The Bombins case: a destination with NO tracked consumer of the good
  // still takes the whole surplus — the source reads 0 (it's spoken for) and
  // the stock shows up on the destination, on a row created for it.
  const raw = {
    Bombins: rows([{ t: "Cotton Plantation", n: 4, done: true }], NW),
    "Cape T": rows([{ t: "Bakery", done: true }], OW),
  };
  L.applyTrade(raw, { Bombins: NW, "Cape T": OW }, [
    { good: "Cotton", from: "Bombins", to: "Cape T" },
  ]);
  const cottonHome = raw.Bombins.find((r) => r.name === "Cotton");
  const cottonAway = raw["Cape T"].find((r) => r.name === "Cotton");
  if (!near(cottonHome.net, 0))
    fail(`an export with no tracked consumer still empties the source, got ${cottonHome.net}`);
  if (!cottonAway || !near(cottonAway.net, cottonHome.produced))
    fail(`the stock should land on the destination, got ${JSON.stringify(cottonAway)}`);

  // Two importers split by NEED first (in flow order): 4 spare − 3 to the
  // first leaves 1 for the second, whose remaining 2 t/min gap is re-priced
  // (OW Cattle Farm is 0.5 t/min → 4 farms), case-insensitively via a ship
  // route. Nothing is left over for pass 2, so needs-splitting still works.
  const two = mk();
  L.applyTrade(two, REG, [
    { good: "Beef", from: "Pasture", to: "Kitchenia" },
    { good: "beef", from: "PASTURE", to: "snackville" },
  ]);
  if (!near(beef(two, "Pasture").net, 0))
    fail("two exports should drain the whole surplus");
  if (!near(beef(two, "Kitchenia").net, 0))
    fail("with both destinations in need, the first gets its need and no more");
  const second = beef(two, "Snackville");
  if (!near(second.net, -2) || !near(second.imp?.[0]?.tpm ?? -1, 1))
    fail(`the second importer gets what's left (1 t/min), got ${JSON.stringify(second.imp)}`);
  if (second.fix?.count !== 4)
    fail(`a part-covered gap is priced on the remainder, got ${JSON.stringify(second.fix)}`);

  // A flow of some other good moves nothing.
  const other = mk();
  L.applyTrade(other, REG, [{ good: "Rum", from: "Pasture", to: "Kitchenia" }]);
  if (!beef(other, "Kitchenia").fix || !near(beef(other, "Pasture").net, 4))
    fail("an unrelated flow must not move goods");
  ok("trade moves the numbers, splits surpluses, re-prices the remainder");
}

// --- trade caps: a link ships at most its tpm ------------------------------
// A cap bounds BOTH passes together; leftovers spread across links in flow
// order (each capped link up to its room, an uncapped one taking the rest),
// and what no link may take stays home — that is how an island retains a
// buffer of its own surplus.
{
  // 8 OW Cattle Farms make 4 t/min of Beef; the takers track no consumers, so
  // everything here rides pass 2 unless a kitchen says otherwise.
  const farms = [{ t: "Cattle Farm", n: 8, done: true }];
  const beef = (ledgers, isle) => ledgers[isle].find((r) => r.name === "Beef");
  const REG = { Pasture: OW, Kitchenia: OW, Snackville: OW };

  // Leftovers split across links: capped first link takes 1.5, the uncapped
  // second takes the remaining 2.5 — previously the first link took all 4.
  const split = { Pasture: rows(farms, OW), Kitchenia: rows([], OW), Snackville: rows([], OW) };
  L.applyTrade(split, REG, [
    { good: "Beef", from: "Pasture", to: "Kitchenia", tpm: 1.5 },
    { good: "Beef", from: "Pasture", to: "Snackville" },
  ]);
  if (!near(beef(split, "Kitchenia")?.net ?? -1, 1.5))
    fail(`a capped link ships its cap, got ${JSON.stringify(beef(split, "Kitchenia"))}`);
  if (!near(beef(split, "Snackville")?.net ?? -1, 2.5))
    fail(`the uncapped link takes the rest, got ${JSON.stringify(beef(split, "Snackville"))}`);
  if (!near(beef(split, "Pasture").net, 0)) fail("an uncapped link still empties the source");

  // Every link capped → the rest stays home. Cap 0 is a real cap: the link
  // stands (its chip shows 0) but nothing moves.
  const keep = { Pasture: rows(farms, OW), Kitchenia: rows([], OW), Snackville: rows([], OW) };
  L.applyTrade(keep, REG, [
    { good: "Beef", from: "Pasture", to: "Kitchenia", tpm: 1 },
    { good: "Beef", from: "Pasture", to: "Snackville", tpm: 0 },
  ]);
  const home = beef(keep, "Pasture");
  if (!near(home.net, 3)) fail(`capped links must leave the rest home, got net ${home.net}`);
  if (!near(home.exp?.find((e) => e.to === "Kitchenia")?.tpm ?? -1, 1))
    fail(`the capped chip carries what moved, got ${JSON.stringify(home.exp)}`);
  if (!near(home.exp?.find((e) => e.to === "Snackville")?.tpm ?? -1, 0))
    fail(`a 0-capped link keeps its (0) chip, got ${JSON.stringify(home.exp)}`);
  if (beef(keep, "Snackville")) fail("a 0-capped link must not create a destination row");

  // Pass 1 respects the cap too: 6 kitchens eat 3, but only 2 may ride — the
  // destination's fix re-prices on the uncovered 1 t/min (OW Cattle Farm is
  // 0.5 t/min → 2 farms), and the source keeps what the cap refused.
  const kitchen = [{ t: "Artisanal Kitchen", n: 6, done: true }];
  const p1 = { Pasture: rows(farms, OW), Kitchenia: rows(kitchen, OW) };
  L.applyTrade(p1, { Pasture: OW, Kitchenia: OW }, [
    { good: "Beef", from: "Pasture", to: "Kitchenia", tpm: 2 },
  ]);
  const dst = beef(p1, "Kitchenia");
  if (!near(dst.net, -1) || dst.fix?.count !== 2)
    fail(`a capped pass-1 ships 2 of the 3 needed, got ${JSON.stringify(dst)}`);
  if (!near(beef(p1, "Pasture").net, 2))
    fail(`the cap spans both passes — nothing extra rides later, got ${beef(p1, "Pasture").net}`);
  ok("caps bound both passes, split leftovers, and keep the rest home");
}

// --- residents eat from the ledger (M8) ------------------------------------
// islandLedger's pop argument goes through the engine's own popTargets, so
// rates, unlock thresholds, the lifestyle toggle and 117's bands are the
// calculator's — each expectation below is residents × the rate in data.json.
{
  // 100 Farmers, default knobs. Fish [0.0025, threshold 50] and Work Clothes
  // [0.0030769, threshold 100] are active; Schnapps' threshold is exactly 100
  // (>= passes); the lifestyle rows (Flour, Jam…) are off by default.
  const led = L.islandLedger([], "anno1800", OW, { farmers: 100 });
  const at = (n) => led.find((r) => r.name === n);
  if (!near(at("Fish")?.used, 100 * 0.0025))
    fail(`100 farmers should eat 0.25 t/min Fish, got ${JSON.stringify(at("Fish"))}`);
  if (!near(at("Schnapps")?.used, 100 * 0.0033333))
    fail("Schnapps' threshold of exactly 100 farmers should count as met");
  if (!near(at("Work Clothes")?.used, 100 * 0.0030769))
    fail("100 farmers should wear 0.30769 t/min of Work Clothes");
  if (at("Flour")) fail("lifestyle needs must stay off by default");
  // Resident rows are end products by definition, carry `res`, and price a fix
  // like any other shortfall: 0.25 t/min of Fish is one Fishery (2 t/min).
  const fish = at("Fish");
  if (!fish?.final || !near(fish?.res, 0.25) || !near(fish?.net, -0.25))
    fail(`the Fish row should be final with res 0.25, got ${JSON.stringify(fish)}`);
  if (fish?.fix?.building !== "Fishery" || fish?.fix?.count !== 1)
    fail(`0.25 t/min of Fish short should ask for 1x Fishery, got ${JSON.stringify(fish?.fix)}`);

  // Below every threshold nothing is eaten: 40 farmers demand nothing at all.
  if (L.islandLedger([], "anno1800", OW, { farmers: 40 }).length)
    fail("40 farmers are under every unlock threshold and should eat nothing");
  // 100 workers drink no Beer (threshold 500) and eat no Bread (150), but do
  // eat Fish — workers' Fish carries no threshold.
  const w = L.islandLedger([], "anno1800", OW, { workers: 100 });
  if (w.find((r) => r.name === "Bread") || w.find((r) => r.name === "Beer"))
    fail("100 workers are under the Bread and Beer thresholds");
  if (!near(w.find((r) => r.name === "Fish")?.used, 100 * 0.0025))
    fail("100 workers should still eat Fish (no threshold on it)");

  // The knobs: lifestyle adds the band-2 rows, the slider scales everything.
  const life = L.islandLedger([], "anno1800", OW, { farmers: 100 }, { lifestyle: true });
  if (!near(life.find((r) => r.name === "Flour")?.used, 100 * 0.0024))
    fail("lifestyle on should add 0.24 t/min of Flour for 100 farmers");
  const half = L.islandLedger([], "anno1800", OW, { farmers: 100 }, { cons: 50 });
  if (!near(half.find((r) => r.name === "Fish")?.used, 100 * 0.0025 * 0.5))
    fail("consumption 50% should halve what residents eat");

  // An empty pop record changes nothing.
  const plain = L.islandLedger([{ t: "Bakery", done: true }], "anno1800", OW, {});
  if (plain.length !== L.islandLedger([{ t: "Bakery", done: true }], "anno1800", OW).length)
    fail("an empty pop record must not change the ledger");
  ok("1800 residents eat at popTargets' rates, gated by thresholds and knobs");
}

// --- 117: the band is the gate, residentUse merges by display name ---------
{
  // 100 Liberti at band 0: only what a fresh residence demands — Sardines,
  // Porridge, Tunics, Pileus. Bread and Beer sit in band 1.
  const r0 = L.residentUse({ liberti: 100 }, "anno117", { band: 0 });
  if (!near(r0.Sardines, 100 * 0.01785) || !near(r0.Porridge, 100 * 0.01388))
    fail(`band 0 should serve Sardines/Porridge, got ${JSON.stringify(r0)}`);
  if (!near(r0.Tunics, 100 * 0.01785) || !near(r0.Pileus, 100 * 0.01666))
    fail("band 0 should clothe Liberti in Tunics and Pileus");
  if (r0.Bread || r0.Beer) fail("band 0 must not serve band-1 needs");
  // The default band (2, like the calculator's) adds them.
  const r2 = L.residentUse({ liberti: 100 }, "anno117");
  if (r2.Bread || !near(r2.Beer, 100 * 0.01428))
    fail(`the default band should add Beer but keep Bread gated, got ${JSON.stringify(r2)}`);
  for (const liberti of [10,50]) {
    const home=L.islandLedger([],"anno117",1,{liberti},{cons:125},undefined,{liberti:1});
    if (!near(home.find(r=>r.name==="Sardines").used,.01785*1.25)) fail("Rome demand changed with occupancy");
  }
  if (L.islandLedger([],"anno117",1,{liberti:50}).length) fail("Missing houses interpreted as residents");
  const mixed=L.islandLedger([{t:"Loom Weavery",n:2,done:true,productivity:{specialist:"Tiranna, Dyed-In-The-Wool Polychromist",percent:135,covered:1}}],"anno117",1);
  if(!near(mixed.find(r=>r.name==="Pigments").used,.675)||!near(mixed.find(r=>r.name==="Tyrian Purple").used,1)) fail("Rome partial specialist coverage");
  ok("117 household demand, supply bands and mixed specialist coverage");
}

// --- residents land BEFORE trade, so links serve real shortfalls -----------
{
  // Ovenia bakes 2 t/min of Bread; Homestead's 1000 workers eat 0.9091 of it
  // and bake none. The link serves the tracked shortfall first, then the rest
  // of the surplus rides the same (first) link — exported means gone.
  const eat = 1000 * 0.0009091;
  const led = {
    Ovenia: L.islandLedger([{ t: "Bakery", n: 2, done: true }], "anno1800", OW),
    Homestead: L.islandLedger([], "anno1800", OW, { workers: 1000 }),
  };
  const bread = (isle) => led[isle].find((r) => r.name === "Bread");
  if (!near(bread("Homestead").used, eat) || !near(bread("Homestead").res, eat))
    fail(`1000 workers should eat ${eat} t/min of Bread before trade`);
  if (!bread("Homestead").fix) fail("an unserved resident shortfall should price a fix");
  L.applyTrade(led, { Ovenia: OW, Homestead: OW }, [
    { good: "Bread", from: "Ovenia", to: "Homestead" },
  ]);
  const home = bread("Homestead");
  if (!near(home.net, 2 - eat) || home.fix)
    fail(`imports should cover the residents and bank the rest, got ${JSON.stringify(home)}`);
  if (!near(home.res ?? 0, eat)) fail("the res chip should survive applyTrade");
  if (!near(bread("Ovenia").net, 0))
    fail("the source's whole Bread surplus should be spoken for");
  ok("resident demand is in the rows applyTrade serves");
}

// --- M9: suggestions pair what's left with what's still short --------------
// suggestTrades reads post-trade ledgers and never mutates them. Cattle Farms
// (OW, 0.5 t/min Beef each) against Artisanal Kitchens (0.5 t/min Beef eaten
// each) keep every number hand-derivable; the kitchens' Goulash surplus and
// Bell Peppers gap must produce NO suggestions, since no island wants the one
// or makes the other — a pairing needs both ends.
{
  const farms = (n) => [{ t: "Cattle Farm", n, done: true }];
  const kitchens = (n) => [{ t: "Artisanal Kitchen", n, done: true }];

  // One surplus, two deficits: Pasture has 4 spare, Kitchenia is short 3,
  // Snackville 1. Largest deficit first, and the second taker gets what the
  // first left, priced separately.
  const led = {
    Pasture: rows(farms(8), OW),
    Kitchenia: rows(kitchens(6), OW),
    Snackville: rows(kitchens(2), OW),
  };
  const sug = L.suggestTrades(led);
  if (sug.length !== 2) fail(`expected 2 suggestions, got ${JSON.stringify(sug)}`);
  const [s1, s2] = sug;
  if (s1?.good !== "Beef" || s1.from !== "Pasture" || s1.to !== "Kitchenia" || !near(s1.tpm, 3))
    fail(`the largest deficit is served first, got ${JSON.stringify(s1)}`);
  if (s2?.good !== "Beef" || s2.from !== "Pasture" || s2.to !== "Snackville" || !near(s2.tpm, 1))
    fail(`the smaller deficit takes the rest, got ${JSON.stringify(s2)}`);
  if (!near(led.Pasture.find((r) => r.name === "Beef").net, 4))
    fail("suggesting must not mutate the ledgers");

  // A spent surplus is not offered twice: 4 spare against two shortfalls of 3.
  // The alphabetically-first of the tied deficits gets its 3; the other is
  // offered only the 1 that remains, never a fresh 3.
  const tied = {
    Pasture: rows(farms(8), OW),
    Aleville: rows(kitchens(6), OW),
    Bunsburg: rows(kitchens(6), OW),
  };
  const tsug = L.suggestTrades(tied);
  if (tsug.length !== 2 || !near(tsug[0].tpm, 3) || tsug[0].to !== "Aleville")
    fail(`tied deficits break on island name, got ${JSON.stringify(tsug)}`);
  if (!near(tsug[1].tpm, 1) || tsug[1].to !== "Bunsburg")
    fail(`the second taker gets the remainder only, got ${JSON.stringify(tsug)}`);

  // A link already covering a flow: run applyTrade first, then suggest on what
  // it left. Pasture→Kitchenia ships the need (3) AND the leftover 1 (pass 2:
  // exported means gone), so Pasture has nothing more to offer and Kitchenia
  // sits on 1 t/min of stock — which is now THE surplus, and the strip chains
  // it onward to Snackville rather than re-offering Pasture's.
  const flows = [{ good: "Beef", from: "Pasture", to: "Kitchenia" }];
  const covered = {
    Pasture: rows(farms(8), OW),
    Kitchenia: rows(kitchens(6), OW),
    Snackville: rows(kitchens(2), OW),
  };
  L.applyTrade(covered, { Pasture: OW, Kitchenia: OW, Snackville: OW }, flows);
  const csug = L.suggestTrades(covered, flows);
  if (csug.length !== 1)
    fail(`a covered flow must not be re-suggested, got ${JSON.stringify(csug)}`);
  if (
    csug[0]?.from !== "Kitchenia" ||
    csug[0].to !== "Snackville" ||
    !near(csug[0].tpm, 1)
  )
    fail(`the chained stock should move onward, got ${JSON.stringify(csug)}`);

  // The both-ways guard: a recorded link the wrong way round (Kitchenia has no
  // Beef to send Pasture, and Pasture isn't short) must not draw the reverse
  // suggestion — the same good never sails both directions between two islands.
  const backwards = [{ good: "Beef", from: "Kitchenia", to: "Pasture" }];
  const wrongway = {
    Pasture: rows(farms(8), OW),
    Kitchenia: rows(kitchens(6), OW),
  };
  L.applyTrade(wrongway, { Pasture: OW, Kitchenia: OW }, backwards);
  const wsug = L.suggestTrades(wrongway, backwards);
  if (wsug.length !== 0)
    fail(`no suggestion may reverse a recorded flow, got ${JSON.stringify(wsug)}`);

  // Balanced books suggest nothing.
  if (L.suggestTrades({ Pasture: rows(farms(8), OW) }).length)
    fail("a lone surplus with no taker is not a suggestion");
  ok("suggestions pair surpluses with deficits and respect existing flows");
}

// --- M9 + M8: resident demand drives suggestions ---------------------------
// The point of the M8 gate: a final good's surplus is only real net of what
// the local population eats. Ovenia bakes 2 t/min of Bread; its own 1000
// workers eat 0.9091, so only the remainder is offered to breadless Homestead.
{
  const eatHome = 1000 * 0.0009091;
  const led = {
    Ovenia: L.islandLedger([{ t: "Bakery", n: 2, done: true }], "anno1800", OW, {
      workers: 1000,
    }),
    Homestead: L.islandLedger([], "anno1800", OW, { workers: 1000 }),
  };
  L.applyTrade(led, { Ovenia: OW, Homestead: OW }, []);
  const sug = L.suggestTrades(led);
  const bread = sug.find((s) => s.good === "Bread");
  if (!bread || bread.from !== "Ovenia" || bread.to !== "Homestead")
    fail(`Ovenia's spare bread should be offered to Homestead, got ${JSON.stringify(sug)}`);
  if (!near(bread.tpm, Math.min(2 - eatHome, eatHome)))
    fail(`the offer is net of Ovenia's own eaters, got ${bread.tpm}`);
  // Both islands are short of Fish nobody catches — no source, no suggestion.
  if (sug.some((s) => s.good === "Fish"))
    fail("a shortfall with no surplus anywhere must stay a shortfall");
  ok("suggestions offer only what residents leave over");
}

// --- taught recipes (M13) -------------------------------------------------
// A packless game's index is whatever the player has taught it. Numbers here
// are Anno 1404's real ones (Bakery: 1t Bread / 30s from Flour; Mill: 1t
// Flour / 15s from Wheat; Wheat Farm: 1t / 30s) — not because the app ships
// them, but because a hand-check against known figures beats invented ones.
{
  // Before teaching: 1404 knows nothing, and every line is free text.
  if (L.buildingOptions("anno1404").length) fail("untaught 1404 should know no buildings");
  if (L.itemGood("Bakery", "anno1404") !== null) fail("untaught Bakery must not parse");

  L.teachRecipes("anno1404", [
    { building: "Bakery", good: "Bread", time: 30, inputs: ["Flour"] },
    { building: "Mill", good: "Flour", time: 15, inputs: ["Wheat"] },
    { building: "Wheat Farm", good: "Wheat", time: 30 },
  ]);

  if (L.buildingOptions("anno1404").join(",") !== "Bakery,Mill,Wheat Farm")
    fail(`taught options wrong: ${L.buildingOptions("anno1404")}`);
  // Occident is region 1 in games.ts — taught buildings exist in EVERY region.
  if (!L.buildingOptionsFor(1, "anno1404").includes("Bakery"))
    fail("taught Bakery missing from an Occident-tagged island's datalist");
  if (L.itemGood("Bakery", "anno1404") !== "Bread") fail("taught Bakery should make Bread");

  const led = L.islandLedger(
    [
      { t: "Bakery", n: 2, done: true },
      { t: "Mill", done: true },
      { t: "wheat farm", n: 3, done: true }, // case-insensitive, like packs
      { t: "Marketplace", done: true }, // untaught free text still skipped
    ],
    "anno1404",
    1
  );
  const at = (n) => led.find((r) => r.name === n);
  // 2 Bakeries: 2 × 60/30 = 4 t/min Bread, eating 4 t/min Flour.
  if (!at("Bread") || !near(at("Bread").net, 4)) fail(`Bread net should be 4, got ${at("Bread")?.net}`);
  // 1 Mill makes 60/15 = 4 t/min Flour — exactly what the bakeries eat.
  if (!near(at("Flour").produced, 4) || !near(at("Flour").net, 0))
    fail(`Flour should balance at 4 made / 4 used, got ${JSON.stringify(at("Flour"))}`);
  // 3 farms make 6 t/min Wheat, the mill eats 4 — surplus 2.
  if (!near(at("Wheat").net, 2)) fail(`Wheat net should be 2, got ${at("Wheat")?.net}`);
  ok("taught recipes: 2 Bakeries + Mill + 3 Wheat Farms balance like 1404");

  // A shortfall prices its fix in taught buildings: bakeries alone are short
  // 4 t/min of Flour, which is one 4 t/min Mill.
  const short = L.islandLedger([{ t: "Bakery", n: 2, done: true }], "anno1404", 1);
  const flour = short.find((r) => r.name === "Flour");
  if (!flour?.fix || flour.fix.building !== "Mill" || flour.fix.count !== 1)
    fail(`Flour fix should be 1× Mill, got ${JSON.stringify(flour?.fix)}`);
  ok("taught recipes: a shortfall names the taught producer");

  // Corrections take: re-teaching the Bakery at half speed halves the rate.
  L.teachRecipes("anno1404", [{ building: "Bakery", good: "Bread", time: 60 }]);
  const slow = L.islandLedger([{ t: "Bakery", done: true }], "anno1404", 0);
  if (!near(slow.find((r) => r.name === "Bread").produced, 1))
    fail("re-taught Bakery should make 1 t/min");
  // ...and a game WITH a pack ignores teaching entirely.
  L.teachRecipes("anno1800", [{ building: "Bogus Hut", good: "Bogus", time: 1 }]);
  if (L.itemGood("Bogus Hut", "anno1800") !== null)
    fail("teaching must never touch a game that has a pack");
  ok("taught recipes: corrections apply, pack games are untouchable");
}

// --- ⚓ bought in: a ticked good stops asking (build 132) -------------------
// The tick says the good arrives from off the map — a Docklands contract —
// so the row keeps its numbers but loses the `fix` that the ⚠ Short line,
// the per-island count and the trade ideas all read. Per island: one
// island's contract says nothing about another's.
{
  const kitchen = [{ t: "Artisanal Kitchen", n: 6, done: true }];
  const farms = [{ t: "Cattle Farm", n: 8, done: true }];
  const beef = (ledgers, isle) => ledgers[isle].find((r) => r.name === "Beef");
  const mk = () => ({
    Pasture: rows(farms, OW),
    Kitchenia: rows(kitchen, OW),
    Snackville: rows(kitchen, OW),
  });

  // Untouched, both kitchen islands are short and priced for building.
  const before = mk();
  if (!before.Kitchenia.find((r) => r.name === "Beef").fix)
    fail("setup: Kitchenia should be short of Beef before anything is ticked");

  const led = mk();
  L.applyExternalTrade(led, { Kitchenia: ["Beef"] });
  const hushed = beef(led, "Kitchenia");
  if (hushed.fix) fail(`a ticked good should lose its fix, got ${JSON.stringify(hushed.fix)}`);
  if (hushed.traded !== true) fail("a ticked good should be flagged traded");
  if (!near(hushed.net, -3) || !near(hushed.used, 3))
    fail(`the numbers should stand — the hole is real, got net ${hushed.net}`);
  if (!beef(led, "Snackville").fix)
    fail("ticking one island must not quiet another");

  // Case-insensitive on both island and good, like every other lookup here.
  const ci = mk();
  L.applyExternalTrade(ci, { kitchenia: ["beef"] });
  if (beef(ci, "Kitchenia").fix) fail("island and good matching should be case-insensitive");

  // A bought-in deficit is covered, so no one is asked to ship to it — but
  // the island that is genuinely short still gets the offer.
  const sug = mk();
  L.applyExternalTrade(sug, { Kitchenia: ["Beef"] });
  const ideas = L.suggestTrades(sug, []);
  if (ideas.some((i) => i.to === "Kitchenia"))
    fail(`a bought-in island should not be offered someone's surplus, got ${JSON.stringify(ideas)}`);
  if (!ideas.some((i) => i.to === "Snackville" && i.from === "Pasture" && i.good === "Beef"))
    fail(`the island still short should keep its suggestion, got ${JSON.stringify(ideas)}`);

  // Empty / unknown input changes nothing, and applyTrade still runs first:
  // ticking after a link keeps whatever the link already covered.
  const none = mk();
  L.applyExternalTrade(none, {});
  if (!beef(none, "Kitchenia").fix) fail("an empty tick list must change nothing");
  const linked = mk();
  L.applyTrade(linked, { Pasture: OW, Kitchenia: OW, Snackville: OW }, [
    { good: "Beef", from: "Pasture", to: "Kitchenia" },
  ]);
  L.applyExternalTrade(linked, { Snackville: ["Beef"] });
  if (beef(linked, "Snackville").fix)
    fail("a tick applied after trade should still quiet the remainder");
  if (!near(beef(linked, "Kitchenia").net, 1))
    fail("ticking elsewhere must not disturb what trade moved");
  ok("⚓ bought in: the row goes quiet, per island, and trade stops offering it");
}

// Two bakeries, one powered. +50 points on one gives 2.5 + 1.
{
  const bakery = { t: "Bakery", done: true, n: 2, e: 1 };
  const productivity = { specialist: "Feras", percent: 150, covered: 1 };
  const boosted = rows([{ ...bakery, productivity }], OW);
  if (boosted.find(r => r.name === "Bread").produced !== 3.5 ||
      boosted.find(r => r.name === "Flour").used !== 3.5) fail("specialist must scale output and inputs");
  const manual = rows([{ ...bakery, productivity: { percent: 175, covered: 1 } }], OW);
  if (manual.find(r => r.name === "Bread").produced !== 2.75) fail("manual total includes power");
  // Build 210: a total read off the game already has a worker shortage in
  // it. Two bakeries at half staff: untouched they make 1; with one typed at
  // 175% that one keeps its 1.75 and only the other is halved.
  {
    const half = { staff: () => 0.5 };
    const made = (items) => L.islandLedger(items, "anno1800", OW, undefined, undefined, undefined, undefined, half)
      .find(r => r.name === "Bread").produced;
    if (made([{ t: "Bakery", done: true, n: 2 }]) !== 1) fail("half staff halves two bakeries");
    if (made([{ t: "Bakery", done: true, n: 2, productivity: { percent: 175, covered: 1 } }]) !== 2.25)
      fail("a typed total is not slowed by a worker shortage");
    if (made([{ t: "Bakery", done: true, n: 2, productivity: { specialist: "Feras", percent: 150, covered: 1 } }]) !== 1.25)
      fail("a specialist bonus is still slowed by a worker shortage");
    if (L.lineBase("Bakery") !== 1 || L.lineBase("Fire Station") !== 0) fail("lineBase");
    if (L.lineOut({ t: "Bakery", done: false, n: 2, e: 1 }) !== 3) fail("lineOut counts an unbuilt line as it would run");
  }
  // Two breweries burn 1 coal/min even when one produces 50% more beer.
  const beer = L.islandLedger([{ t: "Brewery", n: 2, done: true, productivity }], "anno117");
  if (beer.find(r => r.name === "Beer").produced !== 2.5 ||
      beer.find(r => r.name === "Malt").used !== 2.5 ||
      beer.find(r => r.name === "Coal").used !== 1) fail("117 fuel must follow running count");
  if (L.canBuildHere("Cotton Mill", OW, "anno1800") ||
      !L.canBuildHere("Cotton Mill", NW, "anno1800")) fail("regional checklist eligibility");
}

// A fraction of a tonne still needs one whole slaughterhouse at 1 t/min.
{
  const demand = { name: "Sausages", net: -0.09 };
  const chain = (extra = [], bought = []) =>
    L.constructionSteps([demand, ...extra], "anno1800", OW, bought);
  if (chain().map(s => s.building).join() !== "Pig Farm,Slaughterhouse")
    fail("plan pigs ahead of slaughterhouse");
  if (chain([{ name: "Pigs", net: 1 }]).length !== 1 || chain([], ["Pigs"]).length !== 1)
    fail("credit surplus and contracted pigs");
  const shared = chain([{ name: "Pigs", net: -1 }]);
  if (shared.length !== 2 || shared[0].count !== 2) fail("merge current and future pig use");
  const bread = L.constructionSteps([{ name: "Bread", net: -0.1 }], "anno1800", OW);
  // A whole mill always consumes two tonnes of Grain per minute.
  if (bread.map(s => s.building).join() !== "Grain Farm,Flour Mill,Bakery" || bread[0].count !== 2)
    fail("even a small Bread deficit requires a fully supplied mill");
  const loaf = L.constructionSteps([{ name: "Bread", net: -2 }], "anno1800", OW);
  if (loaf.map(s => s.count).join() !== "2,1,2") fail("full demand prices the full chain: " + loaf.map(s => s.count).join());
  // Andonville: 51 Farmer houses consume 510 × .0024 Flour on top of
  // the 2 t/min reserved by two Bakeries, even with little demand for Bread.
  const flour = (lifestyle, off = false) => L.islandLedger([
    { t: "Bakery", n: 2, done: true, off }, { t: "Flour Mill", done: true }
  ], "anno1800", OW, { farmers: 561, workers: 496 }, { cons: 100, lifestyle }, undefined,
    { farmers: 51, workers: 31 }, { empire: { workers: 496 } }).find(r => r.name === "Flour");
  if (Math.abs(flour(true).net + 1.224) > 1e-9 || Math.abs(flour(false).net) > 1e-9 ||
      Math.abs(flour(true, true).used - 1.224) > 1e-9) fail("Flour for Farmers and running Bakeries: " + JSON.stringify(flour(true)));
  const pub = [{ t: "Brewery", done: true }, { t: "Hop Farm", done: true }, { t: "Malthouse", done: true }];
  const drunk = L.islandLedger(pub, "anno1800", OW, { workers: 580 }, { cons: 100 }, undefined, { workers: 29 });
  const hops = (rows) => rows.find(r => r.name === "Hops");
  if (Math.abs(hops(drunk).used - 1) > 1e-9) fail("hops follow brewery capacity: " + hops(drunk).used);
  if (Math.abs(drunk.find(r => r.name === "Beer").produced - 1) > 1e-9) fail("the brewery's capacity is still shown");
  if (Math.abs(hops(L.islandLedger(pub, "anno1800", OW)).used - 1) > 1e-9) fail("no residents typed: flat out");
  // Shipped away = flat out: the whole surplus leaves, so the brewery runs.
  const shipped = L.islandLedger(pub, "anno1800", OW, { workers: 580 }, { cons: 100 }, undefined, { workers: 29 }, { flatOut: new Set(["beer"]) });
  if (Math.abs(hops(shipped).used - 1) > 1e-9) fail("an exported good runs flat out: " + hops(shipped).used);
  // A coal shortage asks for a mine, not a kiln.
  const coal = L.constructionSteps([{ name: "Coal", net: -1 }], "anno1800", OW);
  if (coal[0].building !== "Coal Mine" || coal[0].count !== 1) fail("coal is a Coal Mine: " + JSON.stringify(coal));
  const coat = L.constructionSteps([{ name: "Fur Coats", net: -1 }], "anno1800", OW);
  if (!coat.some(s => s.good === "Cotton Fabric" && !s.building && s.importTpm > 0))
    fail("stop at imported cotton");
  const roman = L.constructionSteps([{ name: "Beer", net: -1 }], "anno117", 2);
  if (!roman.some(s => s.good === "Coal") || !roman.some(s => s.good === "Malt"))
    fail("include brewery fuel and malt");
}

// Build 164 — houses. The wiki ("Needs" rev 25228, Consumption rates): a
// residence eats for its full capacity however many live in it. So where a
// house count is given, a tier eats as houses × full house (Farmers 10,
// Workers 20), and the headcount only decides which needs are unlocked.
{
  // 942 Farmers in 100 houses eat as 1,000: Fish 1000 × 0.0025 = 2.5,
  // Schnapps 1000 × 0.0033333 = 3.3333. Without houses: 942 × 0.0025 = 2.355.
  const pop = { farmers: 942, workers: 766 };
  const bare = L.residentUse(pop, "anno1800");
  if (!near(bare.Fish, (942 + 766) * 0.0025)) fail(`headcount Fish should be 4.27, got ${bare.Fish}`);
  const housed = L.residentUse(pop, "anno1800", {}, undefined, undefined, { farmers: 100 });
  // Farmers scaled to 1,000; Workers have no house count and stay at 766.
  if (!near(housed.Fish, 1000 * 0.0025 + 766 * 0.0025))
    fail(`100 farmer houses + 766 workers should eat 4.415 Fish, got ${housed.Fish}`);
  if (!near(housed.Schnapps, 1000 * 0.0033333 + 766 * 0.0033333))
    fail(`Schnapps should scale with the houses too, got ${housed.Schnapps}`);
  // Both tiers: 100 × 10 + 50 × 20 = 2,000 residents' worth → Fish 5.0.
  const both = L.residentUse(pop, "anno1800", {}, undefined, undefined, { farmers: 100, workers: 50 });
  if (!near(both.Fish, 2000 * 0.0025)) fail(`2,000 capacity should eat 5.0 Fish, got ${both.Fish}`);
  // Workers' Bread is unlocked at 150 Workers and eaten by Workers only:
  // 50 houses × 20 × 0.0009091 = 0.9091.
  if (!near(both.Bread, 1000 * 0.0009091)) fail(`Bread should be 0.9091, got ${both.Bread}`);
  // The unlock gate reads the REAL headcount: 40 Farmers in 20 houses (room
  // for 200) are still under Fish's threshold of 50 and eat nothing.
  const early = L.residentUse({ farmers: 40 }, "anno1800", {}, undefined, undefined, { farmers: 20 });
  if (Object.keys(early).length) fail(`40 farmers unlock nothing, houses or not: ${JSON.stringify(early)}`);
  // A house count for a tier nobody lives in, or another game, changes nothing.
  if (L.houseScale({ farmers: 100 }, "anno1800", { workers: 5 }) !== null)
    fail("houses for an empty tier should be ignored");
  if (L.houseScale({ liberti: 100 }, "anno117", { liberti: 5 }) !== null)
    fail("117 has no fixed full house — no scaling");
  // Build 185: hacienda quarters (wiki "Needs" rev 25228). A plain Jornalero
  // house (10) wants Fried Plantains, Ponchos and Rum; only Hacienda Jornalero
  // Quarters (20) also want Schnapps and Hot Sauce. Obreros likewise: Hot
  // Sauce and Atole are the quarters' alone (40 against a plain house's 20).
  {
    const nw = { jornaleros: 400, obreros: 400 };
    const plain = L.residentUse(nw, "anno1800");
    for (const g of ["Schnapps", "Hot Sauce", "Atole"])
      if (plain[g]) fail(`no hacienda quarters, so nobody wants ${g}: ${plain[g]}`);
    // Everything else is as it was: Plantains 800 × 0.0028571 = 2.28568.
    if (!near(plain["Fried Plantains"], 800 * 0.0028571)) fail(`Plantains should be 2.2857, got ${plain["Fried Plantains"]}`);
    // 5 Jornalero quarters = 100 residents' worth: Schnapps 100 × 0.0033333,
    // Hot Sauce 100 × 0.0025. No house count, and 100 < 400 living there, so
    // the shared needs stay on the headcount.
    const q = L.residentUse(nw, "anno1800", {}, undefined, undefined, undefined, { quarters: { jornaleros: 5 } });
    if (!near(q.Schnapps, 100 * 0.0033333)) fail(`5 quarters drink 0.3333 Schnapps, got ${q.Schnapps}`);
    if (!near(q["Hot Sauce"], 100 * 0.0025)) fail(`5 quarters eat 0.25 Hot Sauce, got ${q["Hot Sauce"]}`);
    if (q.Atole) fail("Jornalero quarters want no Atole");
    if (!near(q["Fried Plantains"], 800 * 0.0028571)) fail(`shared needs unchanged, got ${q["Fried Plantains"]}`);
    // With houses typed, the two add up: 30 houses × 10 + 5 quarters × 20 =
    // 400 Jornaleros; 10 houses × 20 + 3 quarters × 40 = 320 Obreros.
    // Plantains (400 + 320) × 0.0028571; Hot Sauce 100 × 0.0025 + 120 ×
    // 0.0014286; Atole 120 × 0.0028571.
    const both = L.residentUse(nw, "anno1800", {}, undefined, undefined, { jornaleros: 30, obreros: 10 },
      { quarters: { jornaleros: 5, obreros: 3 } });
    if (!near(both["Fried Plantains"], 720 * 0.0028571)) fail(`Plantains should be 2.0571, got ${both["Fried Plantains"]}`);
    if (!near(both["Hot Sauce"], 100 * 0.0025 + 120 * 0.0014286)) fail(`Hot Sauce should be 0.4214, got ${both["Hot Sauce"]}`);
    if (!near(both.Atole, 120 * 0.0028571)) fail(`Atole should be 0.3429, got ${both.Atole}`);
    // The unlock gate still reads the headcount: Schnapps opens at 300
    // Jornaleros in the app's table, so 100 of them in quarters drink none.
    const few = L.residentUse({ jornaleros: 100 }, "anno1800", {}, undefined, undefined, undefined, { quarters: { jornaleros: 5 } });
    if (few.Schnapps) fail("100 Jornaleros have not unlocked Schnapps");
    // Build 187: skyscraper-only goods. 500 Engineers want Glasses (basic,
    // 500 × rate) but not Typewriters, Violins or Chewing Gum — those are
    // "Level 2/3 skyscraper basic needs" on the wiki.
    const eng = L.residentUse({ engineers: 500, investors: 500 }, "anno1800");
    for (const g of ["Typewriter", "Violins", "Chewing Gum", "Biscuits", "Cognac", "Billiard Tables", "Toys"])
      if (eng[g]) fail(`${g} is a skyscraper need and should not be counted: ${eng[g]}`);
    if (!(eng.Glasses > 0)) fail("Engineers still want Glasses");
    // Old World tiers are untouched by any of it.
    if (!near(L.residentUse(pop, "anno1800", {}, undefined, undefined, undefined, { quarters: { jornaleros: 5 } }).Schnapps, bare.Schnapps))
      fail("quarters must not move Old World demand");
  }
  // …and through the ledger: 3 Fisheries make 6.0; 5.0 eaten leaves +1.0.
  const led = L.islandLedger([{ t: "Fishery", n: 3, done: true }], "anno1800", OW, pop, {}, undefined,
    { farmers: 100, workers: 50 });
  if (!near(led.find((r) => r.name === "Fish")?.net, 1.0))
    fail(`3 fisheries against 2,000 capacity should leave +1.0 Fish`);
  ok("houses: a tier eats as houses × full house, gated on the real headcount");
}

// Build 164 — thin margins. Thin = covered, but spare < 10% of what is used.
{
  // The reported save: 3 Schnapps Distilleries (6.0) against 942 Farmers +
  // 766 Workers (1708 × 0.0033333 = 5.6933): spare 0.3067 = 5.4% → thin.
  // Fish: 6.0 − 4.27 = 1.73 spare = 40% → not thin.
  const led = L.islandLedger(
    [{ t: "Fishery", n: 3, done: true }, { t: "Schnapps Distillery", n: 3, done: true }],
    "anno1800", OW, { farmers: 942, workers: 766 });
  const at = (n) => led.find((r) => r.name === n);
  if (!L.thinRow(at("Schnapps"))) fail("Schnapps at +0.31 of 5.69 (5%) should be thin");
  if (L.thinRow(at("Fish"))) fail("Fish at +1.73 of 4.27 (40%) is not thin");
  // Short is short, not thin; Potatoes (no resident eats them) are never thin.
  if (L.thinRow(at("Work Clothes"))) fail("a short row is not 'thin'");
  if (L.thinRow(at("Potatoes"))) fail("only residents' goods can be thin");
  // Exactly at the line: 1,000 farmers eat 2.5 Fish; spare must be < 0.25.
  if (L.thinRow({ name: "Fish", produced: 2.75, used: 2.5, net: 0.25, res: 2.5 }))
    fail("10% spare exactly is not thin");
  if (!L.thinRow({ name: "Fish", produced: 2.7, used: 2.5, net: 0.2, res: 2.5 })) fail("8% spare is thin");
  // Exported or bought-in goods are someone else's margin.
  if (L.thinRow({ name: "Fish", produced: 2.5, used: 2.5, net: 0, res: 2, exp: [{ to: "X", tpm: 0.5 }] }))
    fail("an exported good gives way first — not thin");
  if (L.thinRow({ name: "Fish", produced: 2.5, used: 2.5, net: 0, res: 2.5, traded: true }))
    fail("a bought-in good is not thin");
  ok("thin: under a tenth to spare on a residents' good");
}

// Build 176 — a silo on a farm you have, before another farm. The wiki's Silo
// infobox (rev 30209): +100% productivity for 0.2 t/min of feed, unlocked at
// 300 Workers (Old World), 1 Obrero (New World), 1 Elder (Enbesa).
{
  const farm = [{ t: "Pig Farm", n: 1, done: true }];
  if (L.siloRoom(farm, "anno1800", "ow", { workers: 299 }) !== undefined) fail("no silo offer under 300 Workers");
  const room = () => L.siloRoom(farm, "anno1800", "ow", { workers: 300 });
  if (room()?.["pig farm"] !== 1) fail("at 300 Workers the one bare Pig Farm has room");
  if (L.siloRoom([{ t: "Pig Farm", n: 2, s: 2, done: true }], "anno1800", "ow", { workers: 300 })?.["pig farm"])
    fail("a farm that already has its silo has no room");
  if (L.siloRoom(farm, "anno1800", "nw", { workers: 300 }) !== undefined) fail("the New World waits for an Obrero");
  if (!L.siloRoom(farm, "anno1800", "nw", { obreros: 1 })) fail("…and gets it at 1");
  if (L.siloRoom(farm, "anno117", "la", { workers: 9999 }) !== undefined) fail("no unlock row, no offer (117)");
  // Pigs 0.5 short. A Pig Farm makes 1 t/min, so ONE silo (+5/3) covers it; the
  // silo eats 0.2 Grain, and a Grain Farm makes 1 t/min → 1 Grain Farm first.
  const short = (net) => [{ name: "Pigs", net }];
  const plain = L.constructionSteps(short(-0.5), "anno1800", OW);
  if (plain.map(s => `${s.count} ${s.building}`).join() !== "1 Pig Farm") fail("without silos: another farm");
  // Both silo upgrades and new silo-equipped farms reserve feed in the
  // shared distribution forecast, even when a different island supplies it.
  for (const [gap, free] of [[0.5,room()],[2,{}]]) {
    const inputs = new Map();
    L.constructionSteps(short(-gap),"anno1800",OW,[],free,undefined,undefined,undefined,[],undefined,undefined,inputs);
    if (inputs.get("Grain") !== 0.2) fail("missing planned silo feed for "+gap+" Pigs");
  }
  const withSilo = L.constructionSteps(short(-0.5), "anno1800", OW, [], room());
  if (withSilo.map(s => `${s.count} ${s.silo ? "silo " : ""}${s.building}`).join() !== "1 Grain Farm,1 silo Pig Farm")
    fail("with a bare farm: its feed, then the silo — got " + JSON.stringify(withSilo));
  // 1.8 short with one bare farm: the silo adds 5/3, the rest needs a new farm.
  const both = L.constructionSteps(short(-1.8), "anno1800", OW, [], room());
  if (!both.some(s => s.silo && s.count === 1) || !both.some(s => !s.silo && s.building === "Pig Farm" && s.count === 1))
    fail("silo first, then a farm for the rest — got " + JSON.stringify(both));
  // Grain already spare: the feed costs nothing extra.
  const fed = L.constructionSteps([...short(-0.5), { name: "Grain", net: 1 }], "anno1800", OW, [], room());
  if (fed.length !== 1 || !fed[0].silo) fail("spare grain feeds the silo");
  const beef = (need,grain,room={}) => L.constructionSteps([{name:"Beef",net:-need},{name:"Grain",net:grain}],"anno1800",1,[],room);
  const cattle = beef(1.95,0.39);
  if (cattle[0].building !== "Grain Farm" || cattle[1].count !== 2 || cattle[1].newSilos !== 2 ||
      beef(1.95,0.4).length !== 1) fail("two siloed Cattle Farms require 0.4 t/min Grain");
  if (beef(1.2,1)[0].count !== 1 || beef(1.2,1)[0].newSilos !== 1 || beef(0.5,1)[0].newSilos)
    fail("only include silos that save a farm");
  if (L.constructionSteps([{name:"Beef",net:-1.95}],"anno1800",1)[0].count !== 4)
    fail("keep plain farms below the silo gate");
  ok("silos: offered on an existing farm before a new one");
}

if (failures) {
  console.error(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nall ledger checks passed");
