// Anno 1800 RDA 2.2 / FileDB. Labels and city IDs adapted from NiHoel's
// Anno1800SavegameVisualizer bb40bfcb (tools/params.py and Anno Designer
// presets.json), with factory IDs checked against NiHoel/Anno1800Calculator
// js/params.js. See public/a7s-license.txt. No private save data in that map.
// Square template widths from the same licensed params.py revision above.
import islandSizes from "./a7s-island-sizes.json";
import { readPassages, type Port, type SeedIsland } from "./portMap";
import labels from "./a7s-data.json";
import assets from "./a7s-assets.json";

const hulls: Record<number, string> = assets.hulls;
const products: Record<number, string> = assets.products;
const equipment: Record<number, string> = assets.equipment;
const sockets: Record<string, string> = {
  "Trade Union": "tu", "Town Hall": "th", "Harbourmaster's Office": "hm", "Arctic Lodge": "al",
};
export const buildings: Record<number, string> = {
  ...labels.buildings,
  101284: "Trade Union", 101285: "Town Hall", 101286: "Harbourmaster's Office",
  117858: "Trade Union", 117859: "Town Hall", 117860: "Harbourmaster's Office",
  112678: "Arctic Lodge",
};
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
  port?: Port;
  areaId: number;
  items: Record<string, string[]>;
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

export type SaveShip = { guid: number; region: string; id: string; name: string; type: string; items: string[] };
export type SaveStop = { area: number; load: string[]; unload: string[] };
export type SaveRoute = { id?: number; name: string; ships: string[]; charter: boolean; stops: SaveStop[] };
export type Deposits = { oil: number; clay: number };
export type CapitalMap = { seed?: number; crown?: Deposits; manola?: Deposits };
export type Snapshot = CapitalMap & {
  islands: SaveIsland[];
  ships: SaveShip[];
  routes: SaveRoute[];
  visits: Map<number, Visit[]>;
  tick?: number;
  ports: Record<number, string>;
  hasRoutes: boolean;
  roster?: Set<string>;
};

function text(data: Uint8Array, p: number, n: number) {
  check(n <= 2048 && !(n % 2));
  return utf16.decode(data.subarray(p, p + n)).replace(/[\x00-\x1f]/g, "").trim();
}
function shipId(data: Uint8Array, p: number, n: number) {
  check(n === 8);
  return new DataView(data.buffer, data.byteOffset + p, n).getBigUint64(0, true).toString();
}

// FileDB stores completed exchanges under each port, grouped by route.
// TraderShip is an asset GUID (hull class), not the persistent fleet ID.
export type Visit = {
  area: number;
  hull: number;
  time: number;
  delivered: Record<string, number>;
};

function historyReader(data: Uint8Array, snapshot: Snapshot) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let route = -1, trader = -1, product = 0, tons = 0, finalized = false;
  let visit: Visit | undefined;
  return (area: number, path: string[], tag: string, p: number, n: number) => {
    const depth = path.length;
    if (depth === 7 && tag === "entry") {
      visit = { area, hull: 0, time: 0, delivered: {} };
      route = trader = -1;
      finalized = false;
    }
    if (!visit) return;
    if (depth === 8) {
      if (tag === "ExecutionTime" && n === 8) visit.time = Number(view.getBigUint64(p, true));
      if (tag === "TraderShip" && n) visit.hull = number(data, p, n);
      if (tag === "RouteID" && n) route = number(data, p, n);
      if (tag === "Finalized" && n) finalized = !!number(data, p, n);
      if (!tag) {
        if (finalized && trader === 0 && route >= 0 && visit.hull && Number.isSafeInteger(visit.time) && visit.time > 0) {
          const visits = snapshot.visits.get(route) ?? [];
          visits.push(visit);
          snapshot.visits.set(route, visits);
        }
        visit = undefined;
        return;
      }
    }
    if (depth === 9 && path[8] === "Trader" && tag === "id" && n) trader = number(data, p, n);
    if (path[8] !== "TradedGoods") return;
    if (depth === 9 && tag === "entry") product = tons = 0;
    if (depth !== 10) return;
    if (tag === "GoodGuid" && n) product = number(data, p, n);
    if (tag === "GoodAmount" && n === 4) tons = view.getInt32(p, true);
    // Negative amounts leave the island. Only positive receipts count.
    if (!tag && product && tons > 0) {
      const good = products[product] || "Product #" + product;
      visit.delivered[good] = (visit.delivered[good] || 0) + tons;
    }
  };
}

function readSession(data: Uint8Array, region: string, snapshot: Snapshot) {
  const islands: SaveIsland[] = [];
  const history = historyReader(data, snapshot);
  // MapTemplate records generated deposits even on unowned or renamed islands.
  // MineSlotMapping alternates 64-bit slot IDs and 32-bit asset GUIDs.
  let capital: "crown" | "manola" | undefined;
  let slots: Deposits | undefined;
  const areas = new Map<number, SaveIsland>();
  const inventories = new Set<SaveIsland>();
  let area: SaveIsland | undefined;
  let id = 0,
    owner = -1,
    name = "",
    city = 0;
  // World X/Z of the island's trading post. Exclude standalone piers,
  // airship platforms, Docklands and blueprints. Ignore ambiguous matches.
  const templates: SeedIsland[] = [];
  let origin: { x: number; y: number } | undefined, template = "";
  const positions = new Map<SaveIsland, Port[]>();
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let position: [number, number] | undefined;
  let pier = false, warehouse = false, modules = false;
  let meta = "", vehicle = "", participant = -1, items: string[] = [];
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
    if (path[1] === "MapTemplate") {
      if (parent === "TemplateElement" && tag === "Element") {
        template = "";
        origin = undefined;
        capital = undefined;
        slots = undefined;
      } else if (parent === "Element" && tag === "Position" && n === 8) {
        origin = { x: view.getInt32(p, true), y: view.getInt32(p + 4, true) };
      } else if (parent === "Element" && tag === "MapFilePath" && n && n <= 2048 && !(n % 2)) {
        const file = text(data, p, n).toLowerCase().split(/[\\/]/).pop();
        template = file?.replace(/\.a7m$/, "") ?? "";
        if (region === "ct" && file === "moderate_c_01.a7m") capital = "crown";
        if (region === "nw" && file === "colony01_c_01.a7m") capital = "manola";
      } else if (parent === "MineSlotMapping" && tag === "key" && n === 4) {
        const asset = number(data, p, n);
        slots ??= { oil: 0, clay: 0 };
        if (asset === 101061) slots.clay++;
        if (asset === 102498 || asset === 101062) slots.oil++;
      } else if (parent === "Element" && !tag && path[depth-2] === "TemplateElement") {
        if (capital && slots) snapshot[capital] = slots;
        const size = (islandSizes as Record<string, number>)[template];
        if (origin && Number.isFinite(size)) templates.push({ ...origin, file: template, size });
      }
      return;
    }
    if (path[1] === "AreaInfo") {
      if (path[3] === "PassiveTrade" && path[4] === "History" && path[5] === "TradeRouteEntries") {
        history(id, path, tag, p, n);
        return;
      }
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
      if (!tag && (name || cities[city])) snapshot.ports[id] = name || cities[city];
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
      area = { areaId: Number(tag.slice(12)), items: {}, name: "", region, pop: {}, counts: {}, silos: {}, unknown: [] };
      areas.set(Number(tag.slice(12)), area);
    }
    if (!area || path[3] !== "AreaObjectManager" || path[4] !== "GameObject") return;
    if (depth === 5 && tag === "objects") inventories.add(area);
    if (path[5] !== "objects") return;
    if (depth === 6 && tag === "entry") {
      guid = residents = 0;
      position = undefined;
      pier = warehouse = modules = false;
      meta = vehicle = "";
      participant = -1;
      items = [];
      blueprint = silo = factory = modulePart = false;
    }
    // Participant zero is encoded by an empty ParticipantID branch on ships.
    // Their StateBits describe movement, not building blueprints.
    if (depth === 7 && tag === "ParticipantID") participant = 0;
    if (depth === 8 && parent === "ParticipantID" && tag === "id" && n) participant = number(data, p, n);
    if (depth === 8 && parent === "MetaPersistent" && tag === "MetaID" && n) meta = shipId(data, p, n);
    if (depth === 8 && parent === "Nameable" && tag === "VehicleName" && n) vehicle = text(data, p, n);
    if (depth === 11 && path[7] === "ItemContainer" && path[8] === "SocketContainer" &&
        path[9] === "SocketItems" && parent === "entry" && tag === "GUID" && n) {
      const item = number(data, p, n);
      if (item) items.push(equipment[item] || "Item #" + item);
    }
    if (depth === 8 && parent === "Residence7" && tag === "ResidentCount" && n)
      residents = number(data, p, n);
    if (depth === 8 && parent === "Motorizable" && tag === "HasMotorizingModulePlaced" && n)
      silo = !!number(data, p, n);
    if (depth !== 7) return;
    if (tag === "Position" && n === 12) {
      const x = view.getFloat32(p, true), y = view.getFloat32(p + 8, true);
      if (Number.isFinite(x) && Number.isFinite(y)) position = [x, y];
    }
    if (tag === "LoadingPier") pier = true;
    if (tag === "Warehouse") warehouse = true;
    if (tag === "ModuleOwner") modules = true;
    if (tag === "guid" && n) guid = number(data, p, n);
    if (tag === "StateBits") blueprint = true;
    if (tag === "BuildingModule") modulePart = true;
    if (tag === "Factory7") factory = true;
    if (tag) return;
    if (meta && participant === 0 && (hulls[guid] || vehicle)) {
      const type = hulls[guid] || "Ship #" + guid;
      snapshot.ships.push({ guid, region, id: meta, type, name: vehicle || type + " " + meta, items: [...new Set(items)] });
      return;
    }
    if (blueprint) return;
    if (position && pier && warehouse && !modules && !modulePart) {
      const candidates = positions.get(area) ?? [];
      candidates.push({ area: area.areaId, region, seed: snapshot.seed, x: position[0], y: position[1], passages: [] });
      positions.set(area, candidates);
    }
    const tier = tiers[guid],
      building = buildings[guid];
    if (tier) area.pop[tier] = (area.pop[tier] || 0) + residents;
    else if (building) {
      const socket = sockets[building];
      if (socket && items.length) area.items[socket] = [...new Set([...(area.items[socket] || []), ...items])];
      area.counts[building] = (area.counts[building] || 0) + 1;
      if (livestock.has(building)) area.silos[building] = (area.silos[building] || 0) + Number(silo);
    } else if ((factory && !modulePart) || residents) {
      if (!area.unknown.includes(guid)) area.unknown.push(guid);
    }
  });
  for (const island of islands) {
    const candidates = positions.get(island);
    if (candidates?.length !== 1) continue;
    const port = island.port = candidates[0];
    const containing = templates.filter(t => port.x >= t.x && port.x < t.x + t.size &&
      port.y >= t.y && port.y < t.y + t.size);
    if (containing.length === 1) port.island = containing[0];
  }
  return islands;
}

export async function readA7sSnapshot(file: Blob): Promise<Snapshot> {
  return readSnapshot(file, false);
}

// The first save may have a seed before the player owns any island.
// Keep the stricter island requirement for actual tracker imports.
export async function readCapitalMap(file: Blob): Promise<CapitalMap> {
  const { seed, crown, manola } = await readSnapshot(file, true);
  return { seed, crown, manola };
}

async function readSnapshot(file: Blob, mapOnly: boolean): Promise<Snapshot> {
  const data = await payload(file);
  const sessions: { region: string; bytes: Uint8Array }[] = [];
  const snapshot: Snapshot = { islands: [], ships: [], routes: [], visits: new Map(), ports: {}, hasRoutes: false };
  let session = 0;
  let route: SaveRoute | undefined, stop: SaveStop | undefined;
  let owner = -1, product = 0, loading = true, amount = 0;
  walk(data, (path, tag, p, n) => {
    if (path[0] !== "MetaGameManager") return;
    if (mapOnly && path[1] !== "GameSessions") return;
    if (path.length === 1 && tag === "GameCount" && n === 4) snapshot.tick = number(data, p, n);
    if (path[1] === "GameSessions" && path[4] === "MapGeneratorSettings" && tag === "RandomSeed" && n === 4)
      snapshot.seed ??= number(data, p, n);
    if (path[1] === "MetaGameObjectManager" && path[2] === "MetaObjectMap" &&
        path.length === 4 && tag === "ID" && n === 8) {
      (snapshot.roster ??= new Set()).add(shipId(data, p, n));
    }
    if (path[1] === "SessionTradeRouteManager") {
      const depth = path.length;
      if (depth === 2 && tag === "RouteMap") snapshot.hasRoutes = true;
      if (path[2] !== "RouteMap") return;
      if (depth === 3 && tag === "entry") {
        owner = -1;
        route = { name: "", ships: [], charter: false, stops: [] };
      }
      if (!route) return;
      if (depth === 4) {
        if (tag === "ID" && n) route.id = number(data, p, n);
        if (tag === "Name") route.name = text(data, p, n);
        if (tag === "Ships") {
          check(n % 8 === 0 && n <= 8192);
          for (let i = 0; i < n; i += 8) route.ships.push(shipId(data, p + i, 8));
        }
        if (!tag) {
          if (owner === 0 && route.stops.length) snapshot.routes.push(route);
          route = undefined;
          return;
        }
      }
      if (depth === 5 && tag === "id" && n) {
        if (path[4] === "Owner") owner = number(data, p, n);
        if (path[4] === "Type") route.charter = number(data, p, n) === 1;
      }
      if (!route || path[4] !== "Stations") return;
      if (depth === 5 && tag === "entry") stop = { area: 0, load: [], unload: [] };
      if (!stop) return;
      if (depth === 6 && tag === "AreaID" && n) stop.area = number(data, p, n);
      if (depth === 6 && !tag) {
        if (stop.area) route.stops.push(stop);
        stop = undefined;
      }
      if (!stop || path[6] !== "GoodInfos") return;
      if (depth === 7 && tag === "entry") {
        product = amount = 0;
        loading = true; // FileDB omits IsLoading for a pickup.
      }
      if (depth === 8) {
        if (tag === "ProductGUID" && n) product = number(data, p, n);
        if (tag === "Amount" && n) amount = number(data, p, n);
        if (tag === "IsLoading" && n) loading = !!number(data, p, n);
        if (!tag && product && amount) {
          const goods = loading ? stop.load : stop.unload;
          const good = products[product] || "Product #" + product;
          if (!goods.includes(good)) goods.push(good);
        }
      }
      return;
    }
    if (path[1] !== "GameSessions") return;
    if (path.length === 2 && tag === "key") session = number(data, p, n);
    if (path[3] === "SessionData" && tag === "BinaryData" && n) {
      const region = regions[session];
      if (mapOnly && region !== "ct" && region !== "nw") return;
      if (!region)
        throw new Error(
          "Unsupported game session " + session + ". Use a standard Anno 1800 sandbox or campaign save.",
        );
      sessions.push({ region, bytes: data.subarray(p, p + n) });
    }
  });
  const { islands } = snapshot;
  for (const { region, bytes } of sessions) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    islands.push(...readSession(bytes, region, snapshot));
  }
  if (mapOnly) check(snapshot.seed !== undefined || snapshot.crown || snapshot.manola);
  else {
    check(islands.length && islands.length <= 500);
    readPassages(snapshot);
  }
  return snapshot;
}

export async function readA7s(file: Blob) {
  return (await readA7sSnapshot(file)).islands;
}
