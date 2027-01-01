// Build 197: residents estimated from houses and what is supplied.
// Every expectation is worked out by hand from the wiki's Influx column
// (Needs, rev 25228): Farmers — Market 5, Fish 3, Work Clothes 2.
const { execSync } = require("node:child_process");
const path = require("node:path");
const root = path.join(__dirname, "..");
execSync(
  "npx tsc src/lib/headcount.ts --outDir tests/build --rootDir src/lib --module commonjs " +
    "--target es2020 --resolveJsonModule --esModuleInterop --skipLibCheck --jsx react-jsx",
  { cwd: root, stdio: "inherit" }
);
const H = require("./build/headcount.js");
const pack = require("../src/lib/influx-1800.json");
const C = require("../src/lib/data.json")._C;

let fail = 0;
const check = (name, cond, detail = "") => {
  if (!cond) fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond || detail === "" ? "" : "  → " + detail}`);
};
const row = (name, produced, used, extra = {}) => ({ name, produced, used, net: produced - used, ...extra });
const est = (tid, houses, rows, built = []) => H.estimatePop("anno1800", tid, houses, rows, built);

// --- the pack: basic needs add up to the capacity the app already had -------
for (const [tid, t] of Object.entries(C.POP)) {
  const sum = pack.rows.filter((r) => r[0] === tid && r[2] === "basic").reduce((a, r) => a + r[3], 0);
  check(`${t.lbl}: basic needs fill a house (${t.fh})`, sum === t.fh, String(sum));
}
check("only basic and lifestyle rows carry residents", pack.rows.every((r) => r[2] === "basic" || r[2] === "lifestyle"));

// --- Farmers ----------------------------------------------------------------
// Everything supplied: 65 × (5 + 3 + 2) = 650.
let e = est("farmers", 65, [row("Fish", 2, 1.6), row("Work Clothes", 2, 2)]);
check("all needs met → full houses", e.est === 650 && e.perHouse === 10 && e.short.length === 0, JSON.stringify(e));
check("…and the Market is named as taken on trust", e.assumed.join() === "Market", e.assumed.join());
// No Work Clothes at all: 65 × (5 + 3) = 520.
e = est("farmers", 65, [row("Fish", 2, 1.6)]);
check("a need nothing supplies leaves its residents out", e.est === 520 && e.short[0].name === "Work Clothes" && e.short[0].share === 0, JSON.stringify(e));
// Fish half supplied (makes 1, uses 2 → share 0.5): 65 × (5 + 1.5 + 2) = 552.5 → 553.
e = est("farmers", 65, [row("Fish", 1, 2), row("Work Clothes", 2, 2)]);
check("a short good counts for the share that is there", e.est === 553 && Math.abs(e.short[0].share - 0.5) < 1e-9, JSON.stringify(e));
// Bought in from off the map counts as supplied even though the row reads short.
e = est("farmers", 10, [row("Fish", 0, 1, { traded: true }), row("Work Clothes", 1, 1)]);
check("a good bought in counts as supplied", e.est === 100, JSON.stringify(e));
// Lifestyle: Flour is +1 a house, but only when residents are eating it.
e = est("farmers", 10, [row("Fish", 1, 1), row("Work Clothes", 1, 1), row("Flour", 2, 1)]);
check("a lifestyle good nobody is eating adds nothing", e.est === 100 && e.extra === 0, JSON.stringify(e));
e = est("farmers", 10, [row("Fish", 1, 1), row("Work Clothes", 1, 1), row("Flour", 2, 1, { res: 0.4 })]);
check("…and adds residents above capacity when they are", e.est === 110 && e.extra === 1 && e.full === 10, JSON.stringify(e));

// --- services ---------------------------------------------------------------
// Workers: Market 5, Fish 3, Work Clothes 2, Sausages 3, Bread 3, Soap 2,
// School 2 = 20. School is a line the inventory offers, so it must be ticked.
const fed = ["Fish", "Work Clothes", "Sausages", "Bread", "Soap"].map((g) => row(g, 1, 1));
e = est("workers", 10, fed);
check("a service the inventory offers counts only when ticked", e.est === 180 && e.short.some((s) => s.name === "School"), JSON.stringify(e));
e = est("workers", 10, fed, ["school"]);
check("…ticked, it counts", e.est === 200 && e.short.length === 0, JSON.stringify(e));

// Ten homes with Market, Fish and Clothes + half the Sausages. Restoring
// Sausages adds 15 people. Unopened Bread, Soap and School add nothing.
const workerNeeds = [...fed.slice(0, 2), row("Sausages", 1, 2, { consumers: [{ tier: "workers", tpm: 2 }] })];
e = est("workers", 10, workerNeeds);
check("half-supplied sausages keep the 130 target separate from 115 available",
  e.est === 115 && e.target === 130 && e.repairs.join() === "Sausages", JSON.stringify(e));
e = est("workers", 10, [...fed.slice(0, 2), row("Sausages", 1, 2, { consumers: [{ tier: "artisans", tpm: 2 }] })]);
check("another tier's demand does not increase the Worker target", e.est === 100 && e.target === 100 && !e.repairs.length);
check("no houses → no estimate", est("farmers", 0, []) === null);
check("a game without a pack → no estimate", H.estimatePop("anno117", "liberti", 10, [], []) === null);
check("an unknown tier → no estimate", est("nobody", 10, []) === null);

console.log(fail ? `\n${fail} FAILED` : "\nHEADCOUNT ESTIMATE VERIFIED");
process.exit(fail ? 1 : 0);
