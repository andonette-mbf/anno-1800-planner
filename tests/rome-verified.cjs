// Loaded after engine117.test.cjs compiles the real engine.
const assert = require("node:assert/strict");
const eng = require("./build/engine");
const { datasetFor } = require("./build/dataset");
const { rome, enabled, specialistFor, targetNames } = require("./build/rome");
const { encodeHash, decodeHash } = require("./build/hash");
const state = (packs, extra = {}) => ({ ...eng.defaultStateFor("anno117"), rome: { packs, ...extra } });
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + " vs " + y);
assert.equal(eng.defaultStateFor("anno117").rome.packs, 0);
// scenarios.csv, in bit order Ash, Hippodrome, Delta
const scenarios = [
  [140, 110, 392],
  [144, 113, 446],
  [140, 110, 424],
  [144, 113, 479],
  [229, 140, 451],
  [233, 143, 505],
  [229, 140, 483],
  [233, 143, 538],
];
let combinations = 0;
for (const [packs, expected] of scenarios.entries()) {
  const st = state(packs),
    D = datasetFor(st);
  const regions = Object.keys(D.regions).map(Number);
  const goods = Object.keys(D.goods);
  const items = Object.values(rome.items).filter((i) => enabled(packs, i.p));
  let recipes = 0;
  for (const regionFilter of regions)
    for (const g of goods) {
      const plan = { ...st, regionFilter, sel: { [g]: { mode: "tpm", val: 1 } } };
      recipes += D.recipes(plan, g).length;
      const { demand } = eng.compute(plan);
      for (const [k, v] of Object.entries(demand)) assert.ok(D.goods[k] && Number.isFinite(v) && v > 0, k);
      combinations++;
    }
  assert.deepEqual([recipes, goods.length, items.length], expected);
  assert.equal(!!specialistFor({ packs, specialist: "156688" }), (packs & 3) === 3);
  assert.equal(!!D.pop.scribes, !!(packs & 4));
}
const demand = (packs, extra) => eng.popTargets({ ...state(packs, extra), pop: { liberti: 52 }, cons: 125 });
close(demand(0).sardines, 52 * 0.01785 * 1.25);
assert.equal(demand(0).bread, undefined);
close(demand(0, { gates: ["159339"] }).bread, 52 * 0.016185 * 1.25);
close(demand(1, { specialist: "149292" }).sardines, 52 * 0.01785 * 1.25 * 0.95);
close(demand(1, { specialist: "149292", branch: "normal/boost" }).sardines, 52 * 0.01785 * 1.25 * 0.9);
assert.doesNotMatch(targetNames(rome.items["149292"].effects[0][2], 1), /Gymnasiarch/);
close(eng.effRate(state(0, { specialist: "44075" }), "sardines"), 1.1);
const toga = { ...state(0, { specialist: "160513" }), sel: { togas: { mode: "fac", val: 1 } } };
const chain = eng.compute(decodeHash(encodeHash(toga))).demand;
close(chain.togas, 1.35);
close(chain.pigments, 0.675);
assert.equal(chain.tyrian_purple, undefined);
for (const [season, factor] of Object.entries({ harvest: 2, flood: 0.25, opening: 1.125, steady: 1.3 })) {
  const st = { ...state(4, { season }), regionFilter: 4 };
  close(eng.effRate(st, "reeds"), 2 * factor);
  close(eng.effRate(st, "wheat"), factor);
}
close(eng.effRate({ ...state(0), silo: true }, "sheep"), 16 / 3);
let runs = 0;
for (const [specialist, item] of Object.entries(rome.items)) {
  for (const [mask, branch, id, rate, inputs, fuel] of item.runs) {
    const f = rome.factories[id];
    const st = {
      ...state(mask, { specialist, branch, season: rome.season.includes(id) ? "harvest" : "plain" }),
      regionFilter: f.r,
    };
    const D = datasetFor(st);
    const rec = D.recipes(st, f.g).find((r) => r.building === f.b && Math.abs(r.rate - rate) < 1e-8);
    assert.ok(rec, [specialist, id, branch].join(" "));
    assert.deepEqual(Object.fromEntries(rec.inputs.map((i) => [i.good, i.qty])), inputs);
    close(rec.fuelRate, fuel);
    for (const k in inputs) assert.ok(D.goods[k], k);
    runs++;
  }
}
console.log("Verified 8 entitlement combinations,", combinations, "chains and", runs, "specialist recipes");
