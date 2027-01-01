import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { Label } from "./ui/label";
import { GAME_CONTENT } from "@/lib/games";
import { resourcePlan, powerDefaults } from "@/lib/resourcePlan";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export function ResourcePlan({ review }: { review: (name: string, panel: "resources") => void }) {
  const { data, setResourceTargets } = useCompanion();
  const targets = data.resourceTargets ?? {};
  const { deposits, crops } = resourcePlan(data, targets);
  const edit = (name: string, label: string, fallback = 1) => (
    <Label className="inline-flex items-center gap-2">{label}
      <Input type="number" min={0} max={9999} className="w-16!" aria-label={label}
        placeholder={String(fallback)} value={targets[name] ?? ""}
        onChange={e => {
          const next = { ...targets };
          const value = e.target.valueAsNumber;
          if (!e.target.value) delete next[name];
          else if (Number.isSafeInteger(value) && value >= 0 && value <= 9999) next[name] = value;
          else return;
          setResourceTargets(next);
        }} />
    </Label>
  );
  const next = deposits.find(d => d.gap);
  return <Disclosure className="w-full border-t border-neutral-300 pt-3 text-sm">
    <DisclosureTitle><strong>Resources to secure</strong> · {next
      ? next.name + " · " + next.owned + " of " + next.target + (next.unknown.length ? " recorded · Check counts" : " · Secure " + next.gap + " more")
      : "All deposit targets covered"}</DisclosureTitle>
    <p className="my-2">Counts include undeveloped deposits and paused islands. For mines and clay, the starting target allows one spare deposit beyond those in use. Set your own totals below.</p>
    <Disclosure className="mb-3">
      <DisclosureTitle>Power plan · {deposits[0].target} oil wells · {deposits[1].target} gas wells</DisclosureTitle>
      <div className="my-2 flex flex-wrap gap-3">
        {edit("crown", "Crown Falls oil plants", powerDefaults.crown)}
        {edit("other", "Other oil plants", powerDefaults.other)}
        {edit("fuel", "Fuel stations", powerDefaults.fuel)}
        {edit("buffer", "Spare oil capacity (%)", powerDefaults.buffer)}
        {edit("gas", "Gas plants", powerDefaults.gas)}
      </div>
      <p>Allow 3 wells per oil plant, 1 per fuel station and 6 Arctic wells per gas plant at normal productivity.
        Leave out areas powered by the Manola dam. Clear a field to restore its default.</p>
    </Disclosure>
    {deposits.map(({ name, suggested, owned, target, gap, locations, regions, unknown }) =>
      <Disclosure key={name} className="border-t border-neutral-200 py-2">
        <DisclosureTitle><strong>{name}</strong> · {owned} of {target} recorded · {gap
          ? unknown.length ? "Check counts first" : "Secure " + gap + " more"
          : "Covered"}</DisclosureTitle>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {name !== "Oil" && name !== "Gas" && edit(name, name + " target", suggested)}
          {gap > 0 && <span>Look in {regions.join(" · ")}</span>}
        </div>
        {locations.map(l => <div key={l.island} className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" onClick={() => review(l.island, "resources")}>{l.island} ↗</Button>
          {GAME_CONTENT.anno1800.regionLabels[l.region]} · {l.total == null
            ? l.present ? "Present · Add count" : "Check deposits" : l.total}
          {l.used != null && !!l.total && " · " + l.used + " in use"}
        </div>)}
      </Disclosure>)}
    <Disclosure className="mt-2"><DisclosureTitle>Fertilities still to find · includes fitted seeds in coverage</DisclosureTitle>
      {crops.map(c => <div className="py-1" key={c.label}>
        <p><strong>{c.label}</strong> · {c.missing.join(", ") || "All recorded"}</p>
        <div className="flex flex-wrap gap-2">
          {c.islands.map(name => <Button key={name} variant="outline"
            onClick={() => review(name, "resources")}>Edit {name} fertilities</Button>)}
        </div>
      </div>)}
    </Disclosure>
  </Disclosure>;
}
