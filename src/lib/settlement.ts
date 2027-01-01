import { centralHub, destination } from "./distribution";
import { plannedSeeds } from "./seeds";
// Shared settlement for the live ledger and hypothetical staffing plans.
import { exportGoals, applyContracts, harbour, running } from "./islandSetup";
import { buildingWorkforce, labourPool, poolWorkforce, staffing } from "./workforce";
import { GAME_CONTENT, type Game } from "./games";
import { placedSwaps } from "./items";
import { policyCut } from "./policies";
import { applyExternalTrade, applyTrade, constructionSteps, islandLedger, siloRoom, type LedgerRow } from "./ledger";
import { empirePop } from "./lifestyle";
import type { CompanionData, ShipItem } from "./store";
import { needLimit } from "./needLimit";

export type Slice = Pick<
  CompanionData,
  | "islands"
  | "islandChecks"
  | "islandRegions"
  | "workforceBonus"
  | "islandPop"
  | "popCfg"
  | "islandLinks"
  | "ships"
  | "islandSetups"
  | "islandTrade"
> & Partial<Pick<CompanionData, "islandItems" | "quests">> & {
  /** Opt in only for the staffing preview. Jobs do not create residents in live plans. */
  projectWorkforce?: boolean;
  /** A read-only scenario can change one capital's band without changing its suppliers. */
  deferFirstHouseLifestyle?: Record<string, string[]>;
  prepareBands?: Record<string,number>;
  forecastBand?: { island: string; band: number };
};

/** Every island's ledger AFTER trade — the one settled picture the island
 *  cards, the route board and these tasks all read. Trade moves goods between
 *  islands, so no island's rows can be finished alone. */
export function settledLedgers(d: Slice, game: Game, full = false): Record<string, LedgerRow[]> {
  // One save object is asked for its ledgers many times over — the shell
  // (twice), the Tasks tab, and three more times by every edit's task
  // planning. A save is never changed in place, so the answer is kept per
  // object; nobody may write to the rows they are handed.
  let slot = settledCache.get(d);
  if (!slot) settledCache.set(d, (slot = {}));
  return (slot[`${game}|${full}`] ??= settle(d, game, full));
}
const settledCache = new WeakMap<object, Record<string, Record<string, LedgerRow[]>>>();

// A forecast can change both ends of a route. Keep these rows separate
// from the cached live and full-staffing ledgers.
export function forecastTrade(d: Slice, game: Game, inputs?: Map<string,Map<string,number>>) {
  return inputs?.size ? settle(d,game,true,inputs) : settledLedgers(d,game,true);
}

export function shipFlows(s: ShipItem) {
  if (!s.from || !s.to) return [];
  return [
    ...(s.cargo ?? []).map(good => ({ good, from: s.from!, to: s.to! })),
    ...(s.returnCargo ?? []).map(good => ({ good, from: s.to!, to: s.from! })),
  ];
}

function settle(
  d: Slice, game: Game,
  /** Build 180: ignore staffing — every building at full output. Build advice
   *  and tasks are priced on this, so being short of workers asks for HOUSES
   *  (on the island card) rather than for more farms to staff. */
  full = false, localInputs?: Map<string,Map<string,number>>
): Record<string, LedgerRow[]> {
  const regionNum = GAME_CONTENT[game].regionNum;
  // Ticked links, plus every ship route whose from/to/cargo are all filled in
  // — a recorded route already says the same thing.
  const flows = [
    ...(d.islandLinks || []),
    ...(d.ships || []).flatMap(shipFlows),
  ];
  // Build 186: "make it on…" links. What the destination lacks is asked of the
  // source as demand, so the SOURCE's ledger goes short and gets the build
  // task. Settled by repetition, since a source can itself be supplied.
  const lc = (x: string) => x.trim().toLowerCase();
  const makes = (d.islandLinks || []).filter((l) => l.make);
  const madeAway = new Set(makes.map((l) => `${l.good}|${l.from}`.toLowerCase()));
  const isle = (name: string) => (d.islands || []).find((n) => lc(n) === lc(name));
  let ledgers: Record<string, LedgerRow[]> = {};
  const regions: Record<string, number> = {};
  const cfg=game==="anno117" ? {...d.popCfg,romePacks:d.popCfg?.romePacks??0} : d.popCfg;
  const empire = empirePop(d.islandPop);
  let extra: Record<string, Record<string, number>> = {};
  let asked: { from: string; to: string; name: string; amt: number }[] = [];
  for (let round = 0; round < (makes.length ? 6 : 1); round++) {
    ledgers = {};
    for (const n of d.islands || []) {
      regions[n] = regionNum[(d.islandRegions || {})[n] || ""] || 0;
      // Resident consumption lands here, BEFORE applyTrade, so links serve what
      // the population really leaves uncovered.
      const items = (d.islandChecks || {})[n] || [];
      const rkey = (d.islandRegions || {})[n] || "";
      // Build 181: what this island ships away — those makers run flat out.
      const flatOut = new Set<string>([
        ...flows.filter((f) => f.from.toLowerCase() === n.toLowerCase() && !madeAway.has(`${f.good}|${f.from}`.toLowerCase())).map((f) => f.good.toLowerCase()),
        ...(d.islandSetups?.[n]?.deals || []).filter((x) => x.active).map((x) => x.give.toLowerCase()),
      ]);
      const purpose = d.islandSetups?.[n]?.purpose;
      for (const goal of exportGoals(purpose)) flatOut.add(goal.good.toLowerCase());
      const ratio = full ? {} : staffing(items, labourPool(d, n, game), rkey, game, poolWorkforce(d, n, game)?.rows);
      ledgers[n] = islandLedger(
        items,
        game,
        regions[n],
        (d.islandPop || {})[n],
        d.forecastBand?.island === n ? { ...cfg, band: d.forecastBand.band } :
          d.prepareBands?.[n] != null ? { ...cfg, band: d.prepareBands[n] } : cfg,
        d.popCfg?.supply?.[n],
        d.islandSetups?.[n]?.houses,
        {
          deferFirstHouseLifestyle: d.deferFirstHouseLifestyle?.[n],
          through: needLimit(purpose?.through), empire, region: regions[n], flatOut, extra: extra[n],
          quarters: d.islandSetups?.[n]?.quarters,
          tu: d.islandItems?.[n]?.tu,
          swap: placedSwaps(game, d.islandItems?.[n]),
          eatLess: policyCut(game, d.islandItems?.[n]),
          staff: Object.keys(ratio).length
            ? (b) => ratio[buildingWorkforce(b, rkey, game)?.tier || ""] ?? 1
            : undefined,
        }
      );
      const setup = d.islandSetups?.[n];
      if (setup && GAME_CONTENT[game].portRegions?.includes(d.islandRegions?.[n]) &&
          running(d.islandChecks?.[n] || [], harbour)) {
        applyContracts(ledgers[n], setup);
      }
    }
    // A "make it on" link carries what was asked for and no more.
    const hub = game === "anno1800" ? centralHub(d) : undefined;
    // A ship repeating a capped link must not bypass the cap.
    const seen = new Set<string>();
    const cargo = flows.filter(f => {
      if ("make" in f && f.make) return false;
      const port = hub && destination(d,f.good);
      if (!port || (lc(f.from) !== lc(port) && lc(f.to) !== lc(port))) return true;
      const key = JSON.stringify([lc(f.from), lc(f.to), lc(f.good)]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const outbound = (f: typeof cargo[number]) => hub && lc(f.from) === destination(d,f.good)?.toLowerCase();
    // Finish incoming links first, regardless of entry order. Only real net
    // arrivals or local production can fund the hub's onward deliveries.
    applyTrade(ledgers, regions, hub ? cargo.filter(f => !outbound(f)) : cargo, game, false, localInputs);
    if (hub) {
      const onward = cargo.filter(outbound);
      if (onward.length) applyTrade(ledgers, regions, onward, game, true, localInputs);
    }
    // ⚓ goods bought in from off the map — last, because applyTrade re-prices
    // every fix from what the islands left uncovered.
    applyExternalTrade(ledgers, d.islandTrade || {});
    if (!makes.length) break;
    // What each destination would have had to build for a good made
    // elsewhere — a root shortage or one deep in a chain (Copper for Glasses)
    // alike — is what its maker is asked for.
    const next: typeof extra = {};
    asked = [];
    for (const to of d.islands || []) {
      const mine = makes.filter((l) => lc(l.to) === lc(to) && isle(l.from));
      if (!mine.length) continue;
      const away: Record<string, number> = {};
      for (const l of mine) away[lc(l.good)] = 0;
      constructionSteps(ledgers[to], game, regions[to], [...(d.islandTrade?.[to] || []), ...skipped(d, to)],
        siloRoom(d.islandChecks?.[to] || [], game, d.islandRegions?.[to] || "", empire),
        placedSwaps(game, d.islandItems?.[to]), away, undefined, undefined, plannedSeeds(d,to));
      const seen = new Set<string>();
      for (const l of mine) {
        const g = lc(l.good);
        if (seen.has(g) || away[g] <= 1e-9) continue;
        seen.add(g);
        const from = isle(l.from)!;
        const name = ledgers[to].find((r) => lc(r.name) === g)?.name || l.good;
        (next[from] ??= {})[name] = (next[from][name] || 0) + away[g];
        asked.push({ from, to, name, amt: away[g] });
      }
    }
    if (JSON.stringify(next) === JSON.stringify(extra)) break;
    extra = next;
  }
  // A good the destination is itself short of counts as delivered — the
  // shortage now shows where the work is (the maker's row carries it as used).
  for (const a of asked) {
    const dst = ledgers[a.to].find((r) => r.name === a.name);
    const src = ledgers[a.from].find((r) => lc(r.name) === lc(a.name));
    if (src) (src.exp ??= []).push({ to: a.to, tpm: a.amt });
    if (!dst || dst.net > -1e-9) continue;
    const amt = Math.min(a.amt, -dst.net);
    dst.produced += amt;
    dst.net += amt;
    (dst.imp ??= []).push({ from: a.from, tpm: amt });
    if (dst.net > -1e-9) delete dst.fix;
  }
  return ledgers;
}

/** Goods and buildings you've said you aren't doing on this island (the
 *  Skip button, build 163). Rides `growth.off`, which the unlock steps
 *  already honoured for building names. */
export const skipped = (d: Slice, n: string): string[] => d.islandSetups?.[n]?.growth?.off || [];

/** Build 187: goods another island has been asked to make for this one. */
export const madeFor = (d: Pick<Slice, "islandLinks">, n: string): string[] =>
  (d.islandLinks || []).filter((l) => l.make && l.to.trim().toLowerCase() === n.trim().toLowerCase()).map((l) => l.good);
