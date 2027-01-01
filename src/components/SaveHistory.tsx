"use client";
import { Disclosure, DisclosureTitle } from "./ui/PageLayout";
import React, { useState } from "react";
import { useCompanion, type SaveVersion } from "@/lib/store";
import { Fa, faClockRotateLeft } from "@/lib/fa";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

// Build 196: the copies the server keeps of your synced data, with a Restore
// on each. Signed-in only — without sync there is no server copy to keep.
const KIND: Record<string, string> = {
  archive: "Archived playthroughs · restoring replaces all current saves",
  migration: "Before moving tasks into PostgreSQL",
  aside: "Unsaved changes from a device that was out of date",
  restore: "What a restore replaced",
};

const when = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    year: "numeric",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

interface TableCheck {
  relational: boolean;
  ok: boolean;
  saves: number;
  islands: number;
  tasks: number;
  waiting: string[];
  diffs: string[];
}

export function SaveHistory() {
  const { listVersions, restoreVersion, sync } = useCompanion();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<SaveVersion[] | null | "loading">("loading");
  const [arm, setArm] = useState<number | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [msg, setMsg] = useState("");

  const [tables, setTables] = useState<TableCheck | null | "loading">("loading");
  const checkTables = async () => {
    setTables("loading");
    try {
      const r = await fetch("/api/state/skeleton");
      setTables(r.ok ? ((await r.json()) as TableCheck) : null);
    } catch {
      setTables(null);
    }
  };

  const load = async () => {
    setRows("loading");
    void checkTables();
    setRows(await listVersions());
  };

  return (
    <>
      <h3>Save history</h3>
      <p>Review earlier versions of all synced playthroughs, including changes kept after a sync conflict.</p>
      <Button
        variant="outline"
        className="linkbtn savehist"
        onClick={() => {
          setOpen(true);
          setArm(null);
          setMsg("");
          void load();
        }}
      >
        <Fa icon={faClockRotateLeft} className="mr-1.5" />
        View history
      </Button>
      <Dialog open={open} onOpenChange={v => { if (!restoring) setOpen(v); }}>
        <DialogContent className="saveManager historyManager" showCloseButton={!restoring}>
          <DialogHeader>
            <DialogTitle className="text-[17px] font-semibold">Save history</DialogTitle>
            <DialogDescription className="text-[13px] text-foreground">
              A restore replaces all synced playthroughs across every game and device.
              The previous server version stays in history.
            </DialogDescription>
          </DialogHeader>
          {msg && <p role="status" className="m-0 text-[13px] font-semibold">{msg}</p>}
          {rows === "loading" ? (
            <p className="m-0 text-[13px]">Loading…</p>
          ) : rows === null ? (
            <p className="m-0 text-[13px]">Couldn’t load history. <Button variant="outline" onClick={load}>Try again</Button></p>
          ) : rows.length === 0 ? (
            <p className="m-0 text-[13px]">
              Nothing kept yet. A copy is kept the first time you change something in a sitting,
              and again every ten minutes while you keep going.
            </p>
          ) : (
            <ul className="savehistlist m-0 flex list-none flex-col gap-1.5 p-0">
              {rows.map((v) => (
                <li
                  key={v.id}
                  className="flex items-center gap-3 rounded-(--rs) border border-(color:--line) px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-medium">{when(v.at)}</div>
                    <div className="text-[13px]">{v.note}</div>
                    {KIND[v.kind] && <div className="text-[12px] font-semibold">{KIND[v.kind]}</div>}
                  </div>
                  {arm === v.id ? (
                    <div className="restorePrompt">
                      <strong>Replace all playthroughs with this version?</strong>
                      {sync !== "synced" && <p role="alert">Changes on this device may still be unsynced and could be lost.</p>}
                      <div className="saveActions">
                        <Button variant="outline" disabled={restoring} onClick={() => setArm(null)}>Cancel</Button>
                        <Button variant="primary" disabled={restoring || sync === "syncing"} onClick={async () => {
                          setRestoring(true);
                          const ok = await restoreVersion(v.id);
                          setRestoring(false);
                          setArm(null);
                          setMsg(ok ? `Restored the copy from ${when(v.at)}.` : "Couldn’t confirm the restore. Check your sync status.");
                          if (ok) void load();
                        }}>{restoring ? "Restoring…" : sync === "syncing" ? "Waiting for sync…" : "Restore all saves"}</Button>
                      </div>
                    </div>
                  ) : <Button variant="outline" disabled={restoring}
                    aria-label={`Restore the copy from ${when(v.at)}`}
                    onClick={() => { setMsg(""); setArm(v.id); }}>Restore</Button>}
                </li>
              ))}
            </ul>
          )}
          <Disclosure className="savetables" open={tables === null || (!!tables && tables !== "loading" && !tables.ok)}>
            <DisclosureTitle>Database tables</DisclosureTitle>
            {tables === "loading" ? (
              <p className="m-0">Checking…</p>
            ) : tables === null ? (
              <p className="m-0">Unable to check storage. <Button variant="outline" onClick={checkTables}>Check again</Button></p>
            ) : (
              <>
                <p className="m-0">
                  {tables.saves} save{tables.saves === 1 ? "" : "s"}, {tables.islands} island
                  {tables.islands === 1 ? "" : "s"} and {tables.tasks} task{tables.tasks === 1 ? "" : "s"} —{" "}
                  {tables.ok ? (tables.relational ? "tasks stored in PostgreSQL." : "tasks will move on the next sync.") : <b>check failed.</b>}
                </p>
                {tables.waiting.length > 0 && (
                  <p className="m-0">
                    Waiting for an id (they get one within a moment of the app loading): {tables.waiting.slice(0, 6).join(", ")}{tables.waiting.length > 6 ? ` and ${tables.waiting.length - 6} more` : ""}.
                  </p>
                )}
                {!tables.ok && (
                  <>
                    <ul className="m-0 pl-5">
                      {tables.diffs.slice(0, 8).map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                      {tables.diffs.length > 8 && <li>…and {tables.diffs.length - 8} more</li>}
                    </ul>
                    <Button variant="outline" className="mt-2" onClick={() => void checkTables()}>
                      Check again
                    </Button>
                  </>
                )}
              </>
            )}
          </Disclosure>
        </DialogContent>
      </Dialog>
    </>
  );
}
