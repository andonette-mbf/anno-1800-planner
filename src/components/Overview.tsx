import { useState } from "react";
import { SaveDrop } from "./SaveDrop";
import { buildSteps } from "@/lib/autotasks";
import { isShort, shortRate } from "./trackerShared";
import { supplySteps } from "./BuildList";
import { GAME_CONTENT } from "@/lib/games";
import { DATASETS } from "@/lib/dataset";
import { islandPaused } from "@/lib/islandSetup";
import type { LedgerRow } from "@/lib/ledger";
import type { RouteBoard } from "@/lib/routes";
import { useCompanion } from "@/lib/store";
import { questIsland, taskAboveCap } from "./TasksTab";
import { NextAction, residentFirst } from "./OneMoreThing";
import { Button } from "./ui/button";

export function Overview({ ledgers, fullLedgers, routes, go, review }: {
  review: (island: string) => void;
  fullLedgers: Record<string, LedgerRow[]>;
  ledgers: Record<string, LedgerRow[]>;
  routes: RouteBoard;
  go: (view: "calc" | "islands" | "tasks" | "ships") => void;
}) {
  const { game, data, saveId } = useCompanion();
  const [picked, setPicked] = useState<string>();
  const { islands, quests } = data;
  const steps = buildSteps(data, game);
  const paused = (name: string) => islandPaused(data.islandSetups?.[name]);
  const tasks = residentFirst(quests.map((q, i) => ({ q, i })).filter(({ q }) => !q.done && !q.w &&
    !paused(questIsland(q.t, islands) ?? "") && !taskAboveCap(data, steps, q)), data, steps, ledgers);
  const shortages = islands.map(name => ({
    name,
    goods: (ledgers[name] || []).filter(isShort),
    buildings: supplySteps(data, game, name,
      GAME_CONTENT[game].regionNum[data.islandRegions?.[name] || ""] || 0,
      fullLedgers[name] || []).reduce((total, step) => total + (step.silo ? 0 : step.count), 0),
  })).filter(row => row.goods.length).sort((a, b) => b.goods.length - a.goods.length);
  const count = (n: number, unit: string) => n + " " + unit + (n === 1 ? "" : "s");
  const fresh = !islands.length && !quests.length && !data.ships.length;

  return (
    <div className="overview">
      <h2>{fresh ? "Where would you like to start?" : "Playthrough overview"}</h2>
      {game === "anno1800" && <SaveDrop key={saveId} />}
      <div className="overviewGrid">
        {!!tasks.length && (
          <section className="card supplySummary" aria-label="Next step">
            <div className="overviewHeading">
              <h3>Next step</h3>
              <Button variant="outline" onClick={() => go("tasks")}>Open tasks ({tasks.length})</Button>
            </div>
            <NextAction queue={tasks} picked={picked} setPicked={setPicked}
              note={q => q.note || ""} review={review} />
          </section>
        )}
        {!islands.length && (
          <section className="card">
            <h3>Track an island</h3>
            <p>Record your residents and buildings to see shortages and what to build next.</p>
            <Button variant="primary" onClick={() => go("islands")}>Add your first island</Button>
          </section>
        )}
        {fresh && DATASETS[game].hasCalc && (
          <section className="card">
            <h3>Plan production</h3>
            <p>Choose a good or population target to calculate a production chain. No island required.</p>
            <Button variant="outline" onClick={() => go("calc")}>Open calculator</Button>
          </section>
        )}
        {!!islands.length && (
          <section className="card supplySummary">
            <div className="overviewHeading">
              <h3>Island supply</h3>
              <Button variant="outline" onClick={() => go("islands")}>Review islands</Button>
            </div>
            <p>{shortages.length
              ? count(shortages.length, "island") + " with shortages after trade"
              : `No shortages recorded across ${count(islands.length, "island")}. Check residents and buildings in Islands.`}</p>
            {shortages.map(({ name, goods, buildings }) => (
              <div key={name} className="supplyRow">
                <Button className="font-bold underline underline-offset-4" aria-label={`Review shortages on ${name}`}
                  onClick={() => review(name)}>{name}{paused(name) && " · Tasks paused"}</Button>
                <span>{count(goods.length, "good")} short{buildings > 0 && ` · ${count(buildings, "building")} suggested`}</span>
                <div>{goods.map(r => <span key={r.name}>{r.name} <b>{shortRate(r)} t/min short</b></span>)}</div>
              </div>
            ))}
          </section>
        )}
        {!fresh && <>
          {!tasks.length && (
            <section className="card">
              <h3>No ready tasks</h3>
              <p>Review paused islands, waiting tasks and population goals.</p>
              <Button variant="outline" onClick={() => go("tasks")}>Open tasks</Button>
            </section>
          )}
          <section className="card">
            <h3>{count(routes.legs.length, "trade route")}</h3>
            <p>{routes.issues ? count(routes.issues, "issue") + " to review" :
              routes.legs.length ? "No route issues flagged." : "Assign ships and move spare goods between islands."}</p>
            <Button variant="outline" onClick={() => go("ships")}>Open trade &amp; ships</Button>
          </section>
        </>}
      </div>
    </div>
  );
}
