import type { IslandSetup } from "./islandSetup";

// Keep regional ports distinct even when the same trader appears twice.
export const salePorts = [
  {id:"archie",name:"Sir Archibald Blake",region:"ow"},
  {id:"eli",name:"Eli Bleakworth",region:"ow"},
  {id:"kahina",name:"Madame Kahina",region:"ow"},
  {id:"isabel",name:"Isabel Sarmento",region:"nw"},
  {id:"ketema",name:"Emperor Ketema",region:"en"},
  {id:"nate-cape",name:"Old Nate",region:"ct"},
  {id:"nate-arctic",name:"Old Nate",region:"ar"},
] as const;

export const portNames:Record<string,string>={
  archie:"High Clarence Hall", eli:"Wormways Prison", kahina:"Emporium Exotique", isabel:"El Puerto",
};

const aliases:Record<string,string[]> = {
  archie:["Archibald Blake","Archie"], eli:["Eli"], kahina:["Kahina"], isabel:["Isabel"],
  ketema:["Ketema"], "nate-cape":["Old Nate (Cape Trelawney)"], "nate-arctic":["Old Nate (The Arctic)"],
};
const key = (value:string) => value.trim().toLowerCase().replace(/\s+/g," ");
const traders = new Map<string,string>();
export const traderDestinations = [...new Set(salePorts.flatMap(p => {
  const labels = [portNames[p.id], p.name].filter(Boolean);
  for (const label of [...labels,...(aliases[p.id] ?? [])]) traders.set(key(label),p.name);
  return labels;
}))];
export const neutralTrader = (name:string) => traders.get(key(name));

export type TraderStop = { to:string; via?:string[]; trader:string };
export const itinerary = (to:string, via:string[] = []) =>
  JSON.stringify([...via,to].map(n=>n.trim().toLowerCase()));

export function parseTraderStops(raw: unknown): TraderStop[] {
  const stops = new Map<string,TraderStop>();
  for (const s of Array.isArray(raw) ? raw : []) {
    if (typeof s?.to !== "string" || !s.to.trim() || !salePorts.some(p => p.id === s.trader)) continue;
    if (s.via != null && (!Array.isArray(s.via) || !s.via.every((n:unknown)=>typeof n==="string" && n.trim()))) continue;
    stops.set(itinerary(s.to,s.via ?? []),{to:s.to.trim(),trader:s.trader,...(s.via?.length && {via:s.via})});
  }
  return [...stops.values()];
}

// The departure island owns the instruction. Changing the active hub must
// never turn an old return load into cargo for sale.
export function saleStop(setups: Record<string,IslandSetup> | undefined, from:string, to:string, via:string[] = []) {
  if (!setups) return;
  const key = Object.keys(setups).find(n=>n.toLowerCase()===from.toLowerCase());
  const route = itinerary(to,via);
  const id = key && setups[key]?.traderStops?.find(s=>itinerary(s.to,s.via)===route)?.trader;
  return salePorts.find(p=>p.id===id);
}
