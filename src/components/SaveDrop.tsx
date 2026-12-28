"use client";

import { useRef, useState } from "react";
import { makeSaveExport, useCompanion } from "@/lib/store";
import { GAME_CONTENT } from "@/lib/games";
import { auditInventory, auditKey } from "@/lib/islandAudit";
import { importedTasks, matchIslands, type IslandMatch } from "@/lib/a7sMerge";
import { Button } from "./ui/button";
import Dropdown from "./ui/Dropdown";

type Preview = { file: string; matches: IslandMatch[]; known: Set<string> };
const sum = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);

export function SaveDrop() {
  const { data, game, saves, saveId, importIslands } = useCompanion();
  const name = saves.find((s) => s.id === saveId)?.name || "Current save";
  const picker = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [drag, setDrag] = useState(false);
  const [backup, setBackup] = useState<string>();

  async function read(files: FileList | null) {
    if (!files?.length || busy) return;
    const file = files[0];
    setPreview(undefined);
    if (files.length !== 1 || !/\.a7s$/i.test(file.name)) {
      setStatus("Choose one Anno 1800 .a7s save.");
      return;
    }
    setBusy(true);
    setStatus("Reading " + file.name + " on this device…");
    try {
      const { readA7s, buildings } = await import("@/lib/a7s");
      const rows = await readA7s(file);
      setPreview({
        file: file.name,
        matches: matchIslands(data, rows),
        known: new Set(Object.values(buildings).map(auditKey)),
      });
      setStatus("");
    } catch {
      setStatus(
        "Couldn’t read this save. Choose a complete Anno 1800 single-player .a7s file. Nothing changed.",
      );
    } finally {
      setBusy(false);
    }
  }
  const matches = preview?.matches || [];
  const targets = new Set(matches.map((m) => auditKey(m.target)));
  const conflict = targets.size !== matches.length;
  const gone = preview ? importedTasks(data, matches).length : 0;
  const residents = matches.reduce((n, m) => n + sum(m.source.pop), 0);
  function apply(guide: boolean) {
    if (!preview || conflict) return;
    setBackup(JSON.stringify(makeSaveExport(game, name, data)));
    importIslands(matches, preview.known, guide);
    setStatus(
      "Updated " +
        matches.length +
        " islands in " +
        name +
        " · " +
        residents.toLocaleString() +
        " residents · " +
        (guide ? "Supply and growth tasks updated." : gone + " automatic tasks cleared."),
    );
    setPreview(undefined);
  }
  function download() {
    if (!backup) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([backup], { type: "application/json" }));
    a.download = "anno-before-import.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  return (
    <section className="mb-3 text-sm" aria-label="Import Anno 1800 save">
      <input
        hidden
        type="file"
        accept=".a7s"
        ref={picker}
        aria-label="Choose Anno 1800 save"
        onChange={(e) => {
          void read(e.target.files);
          e.target.value = "";
        }}
      />
      <Button
        variant="dashed"
        className={"w-full py-3 " + (drag ? "bg-accent" : "")}
        disabled={busy}
        onClick={() => picker.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void read(e.dataTransfer.files);
        }}
      >
        {busy ? "Reading save…" : "Drop an Anno 1800 save here or choose an .a7s file"}
      </Button>
      <div role="status">{status}</div>
      {backup && (
        <Button variant="ghost" onClick={download}>
          Download tracker backup from before the last import
        </Button>
      )}
      {preview && (
        <div className="mt-3">
          <strong>
            {preview.file} → {name}
          </strong>
          <p>
            {matches.length} islands · {residents.toLocaleString()} residents. Check the matches below. The
            file stays on this device. Imported tracker data follows your sync settings.
          </p>
          {matches.map(({ source, target }, i) => {
            const old = auditInventory(data.islandChecks[target] || []);
            const counts = new Map(Object.entries(source.counts).map(([n, c]) => [auditKey(n), c]));
            const missing = Array.from(old).filter(
              ([key, v]) => v.count && preview.known.has(key) && !counts.has(key),
            );
            const region = GAME_CONTENT[game].regionLabels[source.region];
            const options = data.islands
              .filter(
                (n) => !data.islandRegions[n] || data.islandRegions[n] === source.region || n === target,
              )
              .map((n) => ({ label: n, value: n }));
            if (!data.islands.some((n) => auditKey(n) === auditKey(source.name)))
              options.unshift({ label: "Add " + source.name, value: source.name });
            return (
              <div
                className="flex flex-wrap items-start justify-between gap-2 border-b border-border py-2"
                key={i}
              >
                <details className="min-w-0 flex-1 basis-52">
                  <summary className="cursor-pointer">
                    <b>{source.name}</b> · {region} · {sum(source.pop)} residents · {sum(source.counts)}{" "}
                    buildings
                  </summary>
                  {Object.keys({ ...data.islandPop[target], ...source.pop }).map((tier) => (
                    <div key={tier}>
                      {tier} · {data.islandPop[target]?.[tier] || 0} → {source.pop[tier] || 0}
                    </div>
                  ))}
                  {Object.entries(source.counts)
                    .sort()
                    .map(([n, c]) => (
                      <div key={n}>
                        {n} · {old.get(auditKey(n))?.count || 0} → {c}
                      </div>
                    ))}
                  {missing.map(([key, v]) => (
                    <div key={key}>
                      {v.name} · {v.count} → 0
                    </div>
                  ))}
                </details>
                <Dropdown
                  ariaLabel={"Tracker island for " + source.name}
                  options={options}
                  value={target}
                  onChange={(value) =>
                    setPreview({
                      ...preview,
                      matches: matches.map((m, j) => (i === j ? { ...m, target: value } : m)),
                    })
                  }
                />
                {!!source.unknown.length && (
                  <small className="w-full">
                    Unmapped game IDs skipped on {source.name} · {source.unknown.join(", ")}
                  </small>
                )}
              </div>
            );
          })}
          {conflict && <p role="alert">Choose a different tracker island for each row.</p>}
          <p>
            This replaces resident totals, mapped building counts and livestock silos, including removals.
            Blueprints are excluded. Personal tasks, history, custom entries, ships, routes and other islands stay.
          </p>
          <p>
            Sync recalculates supply and growth tasks for these islands and keeps your pauses.
            Updating inventory alone clears {gone} unfinished automatic tasks on these islands.
          </p>
          <Button variant="primary" disabled={conflict} onClick={() => apply(true)}>
            Sync and plan next steps
          </Button>{" "}
          <Button variant="outline" disabled={conflict} onClick={() => apply(false)}>
            Update inventory only
          </Button>
          <Button variant="ghost" onClick={() => setPreview(undefined)}>
            Cancel
          </Button>
        </div>
      )}
    </section>
  );
}
