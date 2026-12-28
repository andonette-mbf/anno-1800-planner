// Anno 1800 RDA 2.2 / FileDB. Labels and city IDs adapted from NiHoel's
// Anno1800SavegameVisualizer bb40bfcb (tools/params.py and Anno Designer
// presets.json), with factory IDs checked against NiHoel/Anno1800Calculator
// js/params.js. See public/a7s-license.txt. No private save data in that map.
import labels from "./a7s-data.json";

export const buildings: Record<number, string> = labels.buildings;
const cities: Record<number, string> = labels.cities;
const regions: Record<number, string> = {
  180023: "ow",
  180025: "nw",
  110934: "ct",
  180045: "ar",
  112132: "en",
};
const tiers: Record<number, string> = {
  1010343: "farmers",
  1010344: "workers",
  1010345: "artisans",
  1010346: "engineers",
  1010347: "investors",
  114445: "scholars",
  601445: "tourists",
  406: "investors",
  101254: "jornaleros",
  101255: "obreros",
  5405: "artista",
  24792: "jornaleros",
  24793: "obreros",
  6086: "artista",
  112091: "explorers",
  112652: "technicians",
  114436: "shepherds",
  114437: "elders",
  601888: "engineers",
  601889: "engineers",
  601890: "engineers",
  601882: "investors",
  601883: "investors",
  601884: "investors",
  601886: "investors",
  601891: "investors",
};
const livestock = new Set([
  "Sheep Farm",
  "Pig Farm",
  "Cattle Farm",
  "Cattle Farm (New World)",
  "Goat Farm",
  "Sanga Farm",
  "Alpaca Farm",
  "Nandu Farm",
]);

export interface SaveIsland {
  name: string;
  region: string;
  pop: Record<string, number>;
  counts: Record<string, number>;
  silos: Record<string, number>;
  unknown: number[];
}
const utf16 = new TextDecoder("utf-16le");
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("This isn’t a complete, supported Anno 1800 save. Try a different .a7s file.");
}

// Each block ends in a directory followed by a 32-byte link to the next block.
// The inner payload is a zlib stream even when the archive entry is stored raw.
async function payload(file: Blob) {
  check(file.size > 792 && file.size <= 128 * 1024 * 1024);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const v = new DataView(bytes.buffer);
  const offset = (p: number) => Number(v.getBigUint64(p, true));
  check(new TextDecoder().decode(bytes.subarray(0, 18)) === "Resource File V2.2");
  for (let p = offset(784); p < bytes.length; ) {
    check(p >= 560 && p + 32 <= bytes.length && v.getUint32(p, true) === 0);
    const size = offset(p + 8);
    check(size <= p && size === 560 * v.getUint32(p + 4, true));
    for (let q = p - size; q < p; q += 560) {
      if (utf16.decode(bytes.subarray(q, q + 18)) !== "data.a7s\0") continue;
      const start = offset(q + 520),
        end = start + offset(q + 528);
      check(start >= 792 && end <= q && end > start);
      // Empty zlib terminator followed by the uncompressed byte count.
      const expected = v.getUint32(end - 4, true);
      check(expected > 0 && expected <= 512 * 1024 * 1024);
      const reader = file
        .slice(start, end - 12)
        .stream()
        .pipeThrough(new DecompressionStream("deflate"))
        .getReader();
      const data = new Uint8Array(expected);
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > expected) {
          await reader.cancel();
          throw new Error("This save expands beyond the 512 MB import limit.");
        }
        data.set(value, total - value.length);
      }
      check(total === expected);
      return data;
    }
    const next = offset(p + 24);
    check(next > p);
    p = next;
  }
  throw new Error("No game data found. Choose a manual save or autosave.");
}

// Walk aligned records in place. A full object tree would allocate millions of
// nodes. A tag below 0x8000 opens a branch, an all-zero record closes it.
function walk(data: Uint8Array, visit: (path: string[], tag: string, pos: number, len: number) => void) {
  const v = new DataView(data.buffer, data.byteOffset, data.length);
  const u32 = (p: number) => v.getUint32(p, true);
  const last = data.length - 20;
  check(last > 0 && u32(last + 16) === 0xfffffffd);
  const end = u32(last + 4);
  const names: string[] = [];
  const decoder = new TextDecoder();
  for (const table of [end, u32(last + 8)]) {
    const n = u32(table);
    let start = table + 4 + n * 2;
    check(n <= 65535 && start <= last);
    for (let i = 0; i < n; i++) {
      const stop = data.indexOf(0, start);
      check(stop >= start && stop < last && stop - start < 512);
      names[v.getUint16(table + 4 + 2 * i, true)] = decoder.decode(data.subarray(start, stop));
      start = stop + 1;
    }
  }
  names[1] = "entry";
  names[32768] = "key";
  const stack: string[] = [];
  for (let p = 0; p < end; ) {
    const len = u32(p),
      id = u32(p + 4);
    p += 8;
    if (!id) {
      check(!len);
      if (!stack.length) {
        check(p === end);
        return;
      }
      visit(stack, "", p, 0);
      stack.pop();
      continue;
    }
    const tag = names[id];
    check(tag && p + len <= end && stack.length < 256);
    visit(stack, tag, p, len);
    if (id < 32768) stack.push(tag);
    p += Math.ceil(len / 8) * 8;
  }
  check(false);
}

function number(data: Uint8Array, p: number, n: number) {
  check(n === 1 || n === 2 || n === 4);
  let value = 0;
  while (n) value = value * 256 + data[p + --n];
  return value;
}

function readSession(data: Uint8Array, region: string) {
  const islands: SaveIsland[] = [];
  const areas = new Map<number, SaveIsland>();
  const inventories = new Set<SaveIsland>();
  let area: SaveIsland | undefined;
  let id = 0,
    owner = -1,
    name = "",
    city = 0;
  let guid = 0,
    residents = 0,
    blueprint = false,
    silo = false,
    factory = false,
    modulePart = false;
  walk(data, (path, tag, p, n) => {
    const depth = path.length;
    if (path[0] !== "GameSessionManager") return;
    const parent = path[depth - 1];
    if (path[1] === "AreaInfo") {
      if (depth === 2 && tag === "key") {
        id = number(data, p, n);
        owner = -1;
        name = "";
        city = 0;
      }
      if (depth === 4 && parent === "Owner" && tag === "id" && n) owner = number(data, p, n);
      if (depth !== 3) return;
      if (tag === "CityName" && n) {
        check(n <= 512);
        name = utf16
          .decode(data.subarray(p, p + n))
          .replace(/\0+$/, "")
          .trim();
      }
      if (tag === "CityNameGuid" && n) city = number(data, p, n);
      if (!tag && owner === 0) {
        const row = areas.get(id);
        check(row && inventories.has(row));
        row.name = name || cities[city] || "Island " + id;
        check(
          !(row.name.toLowerCase() in Object.prototype) &&
            !(row.name in Object.prototype) &&
            !/[\x00-\x1f]/.test(row.name),
        );
        islands.push(row);
      }
      return;
    }
    if (path[1] !== "AreaManagers") return;
    if (depth === 2 && tag.startsWith("AreaManager_")) {
      area = { name: "", region, pop: {}, counts: {}, silos: {}, unknown: [] };
      areas.set(Number(tag.slice(12)), area);
    }
    if (!area || path[3] !== "AreaObjectManager" || path[4] !== "GameObject") return;
    if (depth === 5 && tag === "objects") inventories.add(area);
    if (path[5] !== "objects") return;
    if (depth === 6 && tag === "entry") {
      guid = residents = 0;
      blueprint = silo = factory = modulePart = false;
    }
    if (depth === 8 && parent === "Residence7" && tag === "ResidentCount" && n)
      residents = number(data, p, n);
    if (depth === 8 && parent === "Motorizable" && tag === "HasMotorizingModulePlaced" && n)
      silo = !!number(data, p, n);
    if (depth !== 7) return;
    if (tag === "guid" && n) guid = number(data, p, n);
    if (tag === "StateBits") blueprint = true;
    if (tag === "BuildingModule") modulePart = true;
    if (tag === "Factory7") factory = true;
    if (tag || blueprint) return;
    const tier = tiers[guid],
      building = buildings[guid];
    if (tier) area.pop[tier] = (area.pop[tier] || 0) + residents;
    else if (building) {
      area.counts[building] = (area.counts[building] || 0) + 1;
      if (livestock.has(building)) area.silos[building] = (area.silos[building] || 0) + Number(silo);
    } else if ((factory && !modulePart) || residents) {
      if (!area.unknown.includes(guid)) area.unknown.push(guid);
    }
  });
  return islands;
}

export async function readA7s(file: Blob) {
  const data = await payload(file);
  const sessions: { region: string; bytes: Uint8Array }[] = [];
  let session = 0;
  walk(data, (path, tag, p, n) => {
    if (path[0] !== "MetaGameManager" || path[1] !== "GameSessions") return;
    if (path.length === 2 && tag === "key") session = number(data, p, n);
    if (path[3] === "SessionData" && tag === "BinaryData" && n) {
      const region = regions[session];
      if (!region)
        throw new Error(
          "Unsupported game session " + session + ". Use a standard Anno 1800 sandbox or campaign save.",
        );
      sessions.push({ region, bytes: data.subarray(p, p + n) });
    }
  });
  const islands: SaveIsland[] = [];
  for (const { region, bytes } of sessions) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    islands.push(...readSession(bytes, region));
  }
  check(islands.length && islands.length <= 500);
  return islands;
}
