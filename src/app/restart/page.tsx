"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import Dropdown from "@/components/ui/Dropdown";
import Suggest from "@/components/ui/Suggest";
import { GAME_CONTENT } from "@/lib/games";
import { AppProviders, parseSaveExport, useAuth, useCompanion } from "@/lib/store";
import type { Port } from "@/lib/portMap";
import labels from "@/lib/a7s-data.json";

const regions = Object.entries(GAME_CONTENT.anno1800.regionLabels).map(([value, label]) => ({ value, label }));
const cities = Object.values(labels.cities).sort();
type Site = { original: string; name: string; region: string; port?: Port; selected: boolean };
const blank: Site = { original: "", name: "", region: "ow", selected: true };
const valid = (s: string) => !!s && !(s in Object.prototype) && !/[\x00-\x1f]/.test(s);

function Restart() {
  const { data, game, importSave, sync, saves, saveId } = useCompanion();
  const { status } = useAuth();
  const [title, setTitle] = useState("Fresh start");
  const [sites, setSites] = useState<Site[]>([]);
  const [created, setCreated] = useState(false);
  useEffect(() => {
    // A shared fragment can prefill names. Only the button creates a save.
    const q = new URLSearchParams(location.hash.slice(1));
    const original = q.get("original") || "";
    const region = regions.find(r => r.value === q.get("region"))?.value || "ow";
    setTitle(q.get("title") || "Fresh start");
    setSites([{ ...blank, original, region, name: q.get("name") || original }]);
  }, []);
  if (created) return <section className="card">
    <h2>{saves.find(s => s.id === saveId)?.name}</h2>
    <p>New planner save created. Your previous save is still in Manage saves.</p>
    <Button asChild variant="outline"><Link href="/">Open planner</Link></Button>
  </section>;

  const chosen = sites.filter(s => s.selected).map(s => ({
    ...s, name: (s.name.trim() || s.original.trim()), original: s.original.trim(),
  }));
  const unique = (keys: string[]) => new Set(keys.map(k => k.toLowerCase())).size === keys.length;
  const problem = !title.trim() ? "Give this save a name." :
    !chosen.length || chosen.some(s => !valid(s.name) || (s.original && !valid(s.original))) ? "Enter an island name or untick the row." :
    !unique(chosen.map(s => s.name)) || !unique(chosen.map(s => s.region + "/" + (s.original || s.name))) ?
      "Check for duplicate island names." : "";
  function create() {
    if (problem || created) return;
    // Whitelist geography only. Passage times belong to the previous fleet.
    const save = parseSaveExport({
      app: "anno-planner", version: 1, game: "anno1800", name: title,
      data: {
        islands: chosen.map(s => s.name),
        islandRegions: Object.fromEntries(chosen.map(s => [s.name, s.region])),
        islandItems: Object.fromEntries(chosen.filter(s => s.original).map(s => [s.name, { a7sSource: [s.original] }])),
        islandSetups: Object.fromEntries(chosen.filter(s => s.port).map(s => [s.name, { port: { ...s.port, passages: [] } }])),
      },
    });
    if (save) {
      importSave(save);
      setCreated(true);
    }
  }
  function edit(i: number, change: Partial<Site>) {
    setSites(rows => rows.map((s, j) => i === j ? { ...s, ...change } : s));
  }
  return <section className="card grid gap-4 p-5">
    <h1>Start again · Anno 1800</h1>
    <p>Choose the islands you have settled. Your old save stays intact. Only island names, regions and selected positions carry over. The planner creates fresh tasks.</p>
    <label>New planner save<Input value={title} onChange={e => setTitle(e.target.value)} /></label>
    {game === "anno1800" && data.islands.length > 0 && <Button variant="outline" onClick={() =>
      setSites(data.islands.map(name => ({
        name, original: data.islandItems[name]?.a7sSource?.[0] || name,
        region: data.islandRegions[name] || "ow", port: data.islandSetups[name]?.port, selected: false,
      })))}>
      Replace list with islands from {saves.find(s => s.id === saveId)?.name}
    </Button>}
    {sites.map((s, i) => <div key={i} className="grid gap-3 border-t pt-3 sm:grid-cols-3">
      <label className="flex items-center gap-2"><Checkbox checked={s.selected}
        onCheckedChange={v => edit(i, { selected: v === true })} />
        {s.port ? "Use saved position" : "Include without position"}</label>
      <label>Original island<Suggest options={cities} value={s.original}
        onChange={e => edit(i, { original: e.target.value, port: undefined })} /></label>
      <label>Your name<Input value={s.name} placeholder={s.original}
        onChange={e => edit(i, { name: e.target.value })} /></label>
      <Dropdown ariaLabel="Region" options={regions} value={s.region}
        onChange={region => edit(i, { region, port: region === s.region ? s.port : undefined })} />
    </div>)}
    <Button variant="outline" onClick={() => setSites([...sites, blank])}>+ Add island</Button>
    {problem && <small role="status">{problem}</small>}
    <Button variant="primary" disabled={!!problem || status === "loading" || sync === "syncing"} onClick={create}>
      Create new planner save · {chosen.length} {chosen.length === 1 ? "island" : "islands"}
    </Button>
  </section>;
}

export default function RestartPage() {
  return <main className="wrap"><AppProviders><Restart /></AppProviders><footer className="py-4 text-sm">build 360 · Island restart</footer></main>;
}
