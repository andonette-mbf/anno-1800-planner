import { GAME_CONTENT } from "@/lib/games";
import { centralHub, destination } from "@/lib/distribution";
import { useSyncExternalStore } from "react";
import { useCompanion } from "@/lib/store";

// This is a local planning preference. It never creates an island, a role,
// a shipment or a stock record. All goods and both entry points share it.
const changed = "anno-distribution-hub";
const memory = new Map<string,string>();
function subscribe(refresh: () => void) {
  window.addEventListener(changed,refresh);
  window.addEventListener("storage",refresh);
  return () => {
    window.removeEventListener(changed,refresh);
    window.removeEventListener("storage",refresh);
  };
}
export const futureHub = "Future industrial island · Cape Trelawney";
export function useDistributionHub(good?:string) {
  const {data,saveId} = useCompanion();
  const active = (good && destination(data,good)) || centralHub(data);
  const site=data.plannedSites?.find(s=>s.hub);
  const region=GAME_CONTENT.anno1800.regionLabels[site?.region ?? "ct"];
  const preview=site ? "Planned · "+site.name+" · "+region : futureHub;
  const key = "anno_circuit_hub_" + saveId + (active ? ":" + (data.islandSetups[active].id || active) : "");
  const choice = useSyncExternalStore(subscribe, () => {
    try { return memory.get(key) ?? localStorage.getItem(key); }
    catch { return memory.get(key) ?? null; }
  }, () => null);
  const id = (name:string) => data.islandSetups[name]?.id ? "id:"+data.islandSetups[name].id : "name:"+name;
  const assigned = data.islands.filter(name=>data.islandSetups[name]?.responsibilities?.includes("hub"));
  const island = choice == null ? active ?? (assigned.length === 1 ? assigned[0] : undefined) :
    data.islands.find(name=>id(name) === choice);
  const planned = choice === "cape" || (choice == null && !island);
  const hub = planned ? preview : island ?? "";
  const selectHub = (name:string) => {
    const next = name === preview ? "cape" : name ? id(name) : "none";
    try { localStorage.setItem(key,next); memory.delete(key); }
    catch { memory.set(key,next); }
    window.dispatchEvent(new window.Event(changed));
  };
  return {hub, planned, selectHub, preview, region};
}
