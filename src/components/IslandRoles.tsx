import { purposeHint } from "@/lib/advisor";
import { responsibilities, type Responsibility } from "@/lib/islandSetup";
import { Chip } from "./ui/Chip";

export function IslandRoles({ island, selected, change }: {
  island: string; selected: Responsibility[]; change: (roles: Responsibility[]) => void;
}) {
  return <div className="flex flex-wrap gap-1" role="group" aria-label={"Responsibilities for " + island}>
    {(Object.keys(responsibilities) as Responsibility[]).map(r => {
      const on = selected.includes(r);
      return <Chip key={r} title={purposeHint(r)} on={on} onClick={() =>
        change(on ? selected.filter(x => x !== r) : [...selected, r])}>{responsibilities[r]}</Chip>;
    })}
  </div>;
}
