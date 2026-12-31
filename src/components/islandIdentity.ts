import { exportGoals, responsibilities, type IslandSetup } from "@/lib/islandSetup";
import { needLimit } from "@/lib/needLimit";

// Use the save's island order, never the filtered list or the current selection.
const colours = ["#86445b", "#22685f", "#9b521e", "#335e94", "#6b508d", "#55702b", "#976b08", "#17697c"];
export function islandColour(index: number) {
  return colours[index] ?? `hsl(${Math.round(index * 137.508) % 360} 48% 34%)`;
}

export function islandSummary(setup?: IslandSetup) {
  const goals = exportGoals(setup?.purpose);
  const roles = (setup?.responsibilities ?? []).map(r => responsibilities[r]);
  const limit = needLimit(setup?.purpose?.through);
  return [
    ...roles,
    ...goals.map(g => `${g.good} ${g.tpm} t/min`),
    setup?.importOnly?.length ? "Import only · " + setup.importOnly.join(", ") : "",
    limit && "Grow to " + limit.good,
  ].filter(Boolean).join(" · ") || "No purpose set";
}
