"use client";

import { Panel } from "./ui/PageLayout";
import { Label } from "./ui/label";
import { useRef, useState } from "react";
import { GAME_CONTENT, GAMES, type Game } from "@/lib/games";
import {
  DEFAULT_SAVE_NAME, makeSaveExport, parseSaveExport, useAuth, useCompanion,
  type CompanionData, type ParsedImport,
} from "@/lib/store";
import { SaveHistory } from "./SaveHistory";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";

export type SavePage = "saves" | "backups" | "sync";
const gameName = (id: Game) => GAMES.find(g => g.id === id)?.label ?? id;

function useSaveName() {
  const { saves, saveId } = useCompanion();
  return saves.find(s => s.id === saveId)?.name ?? DEFAULT_SAVE_NAME;
}

export function SaveButton({ open }: { open: () => void }) {
  const name = useSaveName();
  return <Button variant="outline" className="saveLaunch" aria-haspopup="dialog"
    title={`Manage saves and backups · ${name}`} onClick={open}>
    <span className="saveLabel">Saves</span> <span className="activeName">{name}</span> ▾
  </Button>;
}

const states = {
  local: "Connecting…", syncing: "Syncing…", synced: "Synced", error: "Sync failed",
};

export function SyncButton({ open }: { open: () => void }) {
  const { status } = useAuth();
  const { sync } = useCompanion();
  if (status === "off" || status === "loading") return null;
  return <Button variant="outline" className="linkbtn syncLaunch" aria-haspopup="dialog"
    title="Sync settings and save history" onClick={open}>
    {status === "anon" ? "Sign in to sync" : states[sync]}
  </Button>;
}

export function SaveManager({ page, change, openSave, openImport }: {
  openSave?:(empty:boolean)=>void; openImport?:()=>void;
  page: SavePage | null; change: (page: SavePage | null) => void;
}) {
  const { status } = useAuth();
  const { game, saveId } = useCompanion();
  const name = useSaveName();
  const trigger = useRef<HTMLElement | null>(null);
  const cloud = status === "authed" || status === "anon";
  return <Dialog open={!!page} onOpenChange={open => { if (!open) change(null); }}>
    <DialogContent className="saveManager"
      onOpenAutoFocus={() => { trigger.current = document.activeElement as HTMLElement; }}
      onCloseAutoFocus={e => {
        if (trigger.current?.isConnected) {
          e.preventDefault();
          trigger.current.focus({ preventScroll: true });
        }
      }}>
      <DialogHeader>
        <DialogTitle>Save management</DialogTitle>
        <DialogDescription>{gameName(game)} · Active save <strong>{name}</strong></DialogDescription>
      </DialogHeader>
      <Tabs value={page ?? "saves"} onValueChange={v => change(v as SavePage)}>
        <TabsList aria-label="Save management">
          <TabsTrigger value="saves">Saves</TabsTrigger>
          <TabsTrigger value="backups">Backups</TabsTrigger>
          {cloud && <TabsTrigger value="sync">Sync</TabsTrigger>}
        </TabsList>
        <TabsContent value="saves">
          <Saves openSave={openSave} key={JSON.stringify([game, saveId])} close={() => change(null)} />
        </TabsContent>
        <TabsContent value="backups">
          <Backups openImport={openImport} key={JSON.stringify([game, saveId])} done={() => openSave ? openSave(false) : change("saves")} />
        </TabsContent>
        {cloud && <TabsContent value="sync"><Sync /></TabsContent>}
      </Tabs>
    </DialogContent>
  </Dialog>;
}

function Contents({ data }: { data: CompanionData }) {
  const count = (n: number, unit: string) => n + " " + unit + (n === 1 ? "" : "s");
  return <p>{count(data.islands.length, "island")} · {count(data.quests.length, "task")} · {count(data.ships.length, "ship")}</p>;
}

type Action = "new" | "copy" | "rename" | "remove";

function Saves({ close, openSave }: { openSave?:(empty:boolean)=>void; close: () => void }) {
  const { saves, saveId, data, setSave, addSave, duplicateSave, renameSave, deleteSave, sync } = useCompanion();
  const { status } = useAuth();
  const name = useSaveName();
  const [action, setAction] = useState<Action | null>(null);
  const [draft, setDraft] = useState("");
  const start = (v: Action) => {
    setDraft(v === "new" ? "Save " + (saves.length + 1) : v === "copy" ? name + " copy" : name);
    setAction(v);
  };
  const last = saves.length === 1;
  const clear = last ? "Clear save" : "Delete save";
  const finish = () => {
    if (action !== "remove" && !draft.trim()) return;
    if (action === "new") addSave(draft.trim());
    if (action === "copy") duplicateSave(draft.trim());
    if (action === "rename") renameSave(saveId, draft.trim());
    if (action === "remove") deleteSave(saveId);
    if (action === "new" || action === "copy") openSave?.(action === "new");
    setAction(null);
    if (action !== "rename") window.scrollTo(0, 0);
  };
  return <>
    <Panel className="savePanel">
      <div className="saveLine">
        <h3>{name}</h3>
        <small>{status === "authed" ? states[sync] : "This browser"}</small>
      </div>
      <Contents data={data} />
      {!action ? <div className="saveActions">
        <Button variant="outline" onClick={() => start("rename")}>Rename</Button>
        <Button variant="outline" onClick={() => start("copy")}>Duplicate</Button>
        <Button variant="ghost" onClick={() => start("remove")}>{clear}</Button>
      </div> : <div className="saveEdit">
        {action === "remove" ? <>
          <strong>{clear} “{name}”?</strong>
          <p>This removes all its islands, tasks, ships and other playthrough data.
            {last && " You’ll be left with an empty tracker."} Download a backup first if you want to keep a copy.</p>
          <div className="saveActions">
            <Button variant="outline" autoFocus onClick={() => setAction(null)}>Cancel</Button>
            <Button variant="primary" onClick={finish}>{clear}</Button>
          </div>
        </> : <form onSubmit={e => { e.preventDefault(); finish(); }}>
          <Label htmlFor="saveDraft">{action === "new" ? "Name your new playthrough" :
            action === "copy" ? "Name the copy" : "New name"}</Label>
          <Input autoFocus id="saveDraft" value={draft} onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)} />
          <div className="saveActions">
            <Button type="submit" variant="primary" disabled={!draft.trim()}>
              {action === "new" ? "Create save" : action === "copy" ? "Create copy" : "Save name"}
            </Button>
            <Button type="button" variant="outline" onClick={() => setAction(null)}>Cancel</Button>
          </div>
        </form>}
      </div>}
    </Panel>
    {!action && <>
      <div className="saveLine">
        <h3>Playthroughs · {saves.length}</h3>
        <Button variant="primary" onClick={() => start("new")}>+ New save</Button>
      </div>
      {saves.map(s => <div key={s.id} className="saveLine saveChoice">
        <span>{s.name}</span>
        {s.id === saveId ? <strong>Active</strong> :
          <Button variant="outline" aria-label={`Switch to ${s.name}`} onClick={() => {
            setSave(s.id); if (openSave) openSave(false); else close(); window.scrollTo(0, 0);
          }}>Switch</Button>}
      </div>)}
      <p>Each playthrough has its own tracker. Calculator plans are shared within this game.</p>
    </>}
  </>;
}

function Backups({ done, openImport }: { openImport?:()=>void; done: () => void }) {
  const { game, data, importSave } = useCompanion();
  const name = useSaveName();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<ParsedImport | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const doExport = () => {
    const json = JSON.stringify(makeSaveExport(game, name, data), null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    const slug =
      name
        .toLowerCase()
        .replace(/[^\w]+/g, "-")
        .replace(/^-+|-+$/g, "") || "save";
    a.download = `anno-${GAME_CONTENT[game].fileSlug}-${slug}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  async function preview(file: File) {
    setBusy(true);
    setMsg("");
    setPending(null);
    try {
      const parsed = parseSaveExport(JSON.parse(await file.text()));
      if (!parsed) throw new Error();
      setPending(parsed);
    } catch {
      setMsg("Choose a valid planner JSON backup. Nothing was imported.");
    } finally {
      setBusy(false);
    }
  }
  return <>
    <Panel className="savePanel">
      <h3>Download “{name}”</h3>
      <Contents data={data} />
      <p>The JSON file contains this playthrough only. Keep it somewhere outside this browser.</p>
      <Button variant="primary" onClick={doExport}>Download backup</Button>
    </Panel>
    <h3>Import a planner backup</h3>
    <p>Review a JSON file and open it as a new save. Existing saves stay intact.</p>
    <input hidden ref={fileRef} type="file" accept=".json,application/json" aria-label="Planner backup file"
      onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void preview(file);
      }} />
    <Button variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
      {busy ? "Checking file…" : "Choose JSON file"}
    </Button>
    {msg && <p role="alert">{msg}</p>}
    {pending && <Panel className="savePanel backupPreview" role="status">
      <h3>{gameName(pending.game)} · {pending.name}</h3>
      <Contents data={pending.data} />
      {pending.game !== game && <p>Importing switches the planner to {gameName(pending.game)}.</p>}
      <div className="saveActions">
        <Button variant="primary" onClick={() => { importSave(pending); done(); window.scrollTo(0, 0); }}>
          {pending.game !== game ? "Switch game and import" : "Import as new save"}
        </Button>
        <Button variant="outline" onClick={() => setPending(null)}>Cancel</Button>
      </div>
    </Panel>}
    {game === "anno1800" && (openImport ? <Button variant="outline" onClick={openImport}>Import game save (.a7s)</Button> : <p>For a game save (.a7s), use the import tool in Islands.</p>)}
  </>;
}

function Sync() {
  const { status, login, logout } = useAuth();
  const { sync, retrySync } = useCompanion();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (status === "anon") return (
    <Panel className="savePanel"><form onSubmit={async e => {
      e.preventDefault();
      if (!password || busy) return;
      setError("");
      setBusy(true);
      const ok = await login(password);
      setBusy(false);
      if (ok) setPassword("");
      else setError("Couldn’t sign in. Check your passphrase and connection.");
    }}>
      <h3>Sync across devices</h3>
      <p>Your playthroughs are stored in this browser. Sign in to sync all games and access save history.</p>
      <Label htmlFor="savePassword">Passphrase</Label>
      <Input id="savePassword" type="password" autoComplete="current-password" value={password}
        onChange={e => setPassword(e.target.value)} />
      {error && <p role="alert">{error}</p>}
      <Button variant="primary" type="submit" disabled={busy || !password}>{busy ? "Signing in…" : "Sign in"}</Button>
    </form></Panel>
  );
  return <>
    <Panel className="savePanel">
      <div className="saveLine">
        <h3 role="status">{states[sync]}</h3>
        <Button variant="outline" disabled={busy || sync === "syncing" || sync === "local"} onClick={async () => {
          setBusy(true);
          setError("");
          if (!(await logout())) setError("Couldn’t sign out. Check your connection and try again.");
          setBusy(false);
        }}>Sign out</Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {sync === "error" ? <>
        <p>Sync didn’t finish. Keep this browser’s data until you reconnect. You can download a backup first.</p>
        <Button variant="primary" onClick={retrySync}>Retry sync</Button>
      </> : <p>Sync covers playthroughs across all games. Signing out leaves the local copies in this browser.</p>}
    </Panel>
    <SaveHistory />
  </>;
}
