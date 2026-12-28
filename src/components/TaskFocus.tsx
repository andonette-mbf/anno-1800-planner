import { useEffect, useState } from "react";
import { GAME_CONTENT, gameKey } from "@/lib/games";
import { taskIsle } from "@/lib/autotasks";
import { useCompanion, type QuestItem } from "@/lib/store";
import { taskCategory } from "./TaskFilters";
import { Dropdown } from "./ui/Dropdown";

// A local view preference. Never write task order, island pauses or growth caps.
export function useTaskFocus() {
  const { game, saveId, data } = useCompanion();
  const key = gameKey(game, "anno_task_focus_" + saveId);
  const [choice, setChoice] = useState({ key: "", value: "" });
  useEffect(() => {
    try { setChoice({ key, value: localStorage.getItem(key) || "" }); }
    catch { setChoice({ key, value: "" }); }
  }, [key]);
  const change = (value: string) => {
    setChoice({ key, value });
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch { /* usable in memory when storage is disabled */ }
  };
  const islandKey = (name: string) => "island:" + (data.islandSetups?.[name]?.id ?? name);
  const regions = GAME_CONTENT[game].regionLabels;
  const groups = [
    { group: "Work", options: [
      { value: "", label: "No focus" },
      { value: "growth", label: "Growth" },
      { value: "unlock", label: "Unlocks" },
      { value: "supply", label: "Supply" },
      { value: "personal", label: "Personal" },
    ] },
    { group: "Islands", options: data.islands.map(label => ({ value: islandKey(label), label })) },
    { group: "Regions", options: Object.entries(regions).map(([id, label]) => ({ value: "region:" + id, label })) },
  ].filter(group => group.options.length);
  const value = choice.key === key && groups.some(g => g.options.some(o => o.value === choice.value))
    ? choice.value : "";
  const matches = ({ q }: { q: QuestItem }) => {
    if (!value) return true;
    const island = taskIsle(data, q);
    if (value.startsWith("island:")) return !!island && islandKey(island) === value;
    if (value.startsWith("region:")) {
      const region = value.slice(7);
      // Expeditions are issued on the departing island before settlement.
      return (!!island && data.islandRegions?.[island] === region) ||
        (taskCategory(q) === "unlock" && q.t.endsWith(": Prepare " + regions[region] + " expedition"));
    }
    return taskCategory(q) === value;
  };
  const island = data.islands.find(name => islandKey(name) === value);
  // Moving an older suggestion down lets four more completions pass.
  const done = data.quests.filter(q => q.done).length;
  const [later, setLater] = useState<{key:string; id:string; done:number}[]>([]);
  const active = later.filter(x => x.key === key && done >= x.done && done < x.done + 4);
  const deferred = new Set(active.map(x => x.id));
  const defer = (id: string) => setLater([...active, {key, id, done}]);
  const allowOverdue = value === "unlock" || value === "growth";
  return { value, change, groups, matches, island, allowOverdue, deferred, defer };
}

export type Focus = ReturnType<typeof useTaskFocus>;

export function TaskFocus({ focus, count }: { focus: Focus; count: number }) {
  return <div className="flex flex-wrap items-center gap-2 text-sm min-w-0">
    <span>Focus</span>
    <Dropdown ariaLabel="Task focus" className="max-w-44" options={focus.groups}
      value={focus.value} onChange={focus.change} />
    {focus.value && <span role="status" className="muted">{count ? count + " matching" : "No matches"}</span>}
  </div>;
}
