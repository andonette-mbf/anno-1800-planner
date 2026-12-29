import { islandPaused, pausePatch } from "@/lib/islandSetup";
import { useCompanion } from "@/lib/store";
import { Button } from "./ui/button";

export function IslandPause({ name, showName = false }: { name: string; showName?: boolean }) {
  const { data, setIslandSetup } = useCompanion();
  const setup = data.islandSetups[name];
  const paused = islandPaused(setup);
  const action = paused ? "Resume" : "Pause";
  return <Button variant={paused ? "primary" : "outline"} className="qsleep whitespace-nowrap"
    aria-label={action + " " + name}
    title={paused ? "Return " + name + " to the task list" :
      "Hide tasks for " + name + ". Production and resources still count."}
    onClick={() => setIslandSetup(name, pausePatch(setup, !paused))}>
    <span aria-hidden="true">{paused ? "▶ " : "⏸ "}</span>{action}{showName && " " + name}
  </Button>;
}
