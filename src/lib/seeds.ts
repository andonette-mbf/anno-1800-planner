import pack from "./items-1800.json";
import type { CheckItem, CompanionData, Productivity } from "./store";

// Fertility labels follow the island picker. The item cards use singular names.
const labels: Record<string,string> = {
  Potato: "Potatoes", "Red Pepper": "Red Peppers", Grape: "Grapes",
  Coffee: "Coffee Beans", Plantain: "Plantains", Spice: "Spices",
};
const key = (name: string) => name.trim().toLowerCase();
type Seed = { name: string; crop: string; percent: number; targets: string[] };
export const seeds = new Map<string, Seed>();
for (const item of pack.sockets.find(s => s.id === "tu")!.items) {
  const crop = item.fx?.match(/(?:^| · )([^·]+?) Fertility Provided/)?.[1];
  if (!crop || !item.tgt || item.tgt.startsWith("All ")) continue;
  const percent = 100 + Number(item.fx?.match(/Productivity: ([+-]\d+)%/)?.[1] ?? 0);
  const targets = item.tgt.split(", ").map(key);
  seeds.set(key(item.n), { name: item.n, crop: labels[crop] ?? crop, percent, targets });
}
export function seedItem(name?: string) {
  return name ? seeds.get(key(name)) : undefined;
}
export function farmSeed(line: CheckItem) {
  const seed = seedItem(line.productivity?.specialist);
  return seed?.targets.includes(key(line.t)) ? seed : undefined;
}

type Island = Pick<CompanionData,"islandChecks"> & Partial<Pick<CompanionData,"islandItems">>;
export function islandSeeds(d: Island, island: string) {
  return farmSeeds(d.islandChecks?.[island] || [], d.islandItems?.[island]?.tu);
}

function farmSeeds(lines: CheckItem[], tu: string[] = []) {
  const result = new Map<string, Seed>();
  for (const name of tu) {
    const seed = seedItem(name);
    if (seed) for (const t of seed.targets) result.set(t, seed);
  }
  for (const line of lines) {
    const seed = farmSeed(line);
    if (seed) result.set(key(line.t), seed);
  }
  return result;
}

// Keep the farm picker and the Trade Union socket in sync. Only one seed
// variety per crop can be modelled on an island's pooled farm line.
export function fitSeed(d: CompanionData, island: string, seed: Seed, on: boolean) {
  const sockets = { ...d.islandItems?.[island] };
  const tu = (sockets.tu || []).filter(n => on ? seedItem(n)?.crop !== seed.crop : key(n) !== key(seed.name));
  if (on) tu.push(seed.name);
  if (tu.length) sockets.tu = tu;
  else delete sockets.tu;
  const islandItems = { ...d.islandItems };
  if (Object.keys(sockets).length) islandItems[island] = sockets;
  else delete islandItems[island];
  const lines = (d.islandChecks[island] || []).map(line => {
    if (!seed.targets.includes(key(line.t))) return line;
    if (!on) return farmSeed(line) === seed ? { ...line, productivity: undefined } : line;
    return { ...line, productivity: { specialist: seed.name, percent: seed.percent, covered: line.n || 1 } };
  });
  return { ...d, islandItems, islandChecks: { ...d.islandChecks, [island]: lines } };
}

// New farms are planned inside the same union. A player who explicitly
// limited coverage keeps that limit and gets ordinary rates on new farms.
export function resizedProductivity(line: CheckItem, n: number, tu?: string[]): Productivity | undefined {
  const mod = line.productivity;
  if (!mod) {
    const seed = tu?.map(seedItem).find(s => s?.targets.includes(key(line.t)));
    return seed && { specialist: seed.name, percent: seed.percent, covered: n };
  }
  const all = farmSeed(line) && mod.covered === (line.n || 1);
  return { ...mod, covered: all ? n : Math.min(n, mod.covered) };
}

export function plannedSeeds(d: Island, island: string) {
  return newFarmSeeds(d.islandChecks?.[island] || [], d.islandItems?.[island]?.tu);
}

export function newFarmSeeds(lines: CheckItem[], tu?: string[]) {
  const result = farmSeeds(lines, tu);
  for (const line of lines) {
    if (line.productivity && (!farmSeed(line) || line.productivity.covered < (line.n || 1))) result.delete(key(line.t));
  }
  return result;
}
