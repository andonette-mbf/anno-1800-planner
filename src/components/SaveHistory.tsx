"use client";
import React, { useState } from "react";
import { useCompanion, type SaveVersion } from "@/lib/store";
import { Fa, faClockRotateLeft } from "@/lib/fa";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

// Build 196: the copies the server keeps of your synced data, with a Restore
// on each. Signed-in only — without sync there is no server copy to keep.
const KIND: Record<string, string> = {
  aside: "Unsaved changes from a device that was out of date",
  restore: "What a restore replaced",
};

const when = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

interface TableCheck {
  ok: boolean;
  saves: number;
  islands: number;
  tasks: number;
  waiting: string[];
  diffs: string[];
}

export function SaveHistory() {
  const { listVersions, restoreVersion } = useCompanion();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<SaveVersion[] | null | "loading">("loading");
  const [arm, setArm] = useState<number | null>(null);
  const [msg, setMsg] = useState("");

  // M14 stage 1: the saves and islands tables, checked against the save.
  const [tables, setTables] = useState<TableCheck | null | "loading">("loading");
  const checkTables = async (copy = false) => {
    setTables("loading");
    try {
      const r = await fetch("/api/state/skeleton", { method: copy ? "POST" : "GET" });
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
        History
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto text-foreground sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-[17px] font-semibold">Save history</DialogTitle>
            <DialogDescription className="text-[13px] text-foreground">
              Earlier copies of everything you sync — all games and saves together. Restoring one
              replaces what you have now on every device; what you have now is kept in this list
              too, so you can go back.
            </DialogDescription>
          </DialogHeader>
          {msg && <p className="m-0 text-[13px] font-semibold">{msg}</p>}
          {rows === "loading" ? (
            <p className="m-0 text-[13px]">Loading…</p>
          ) : rows === null ? (
            <p className="m-0 text-[13px]">The history could not be loaded. Try again shortly.</p>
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
                  <Button
                    variant="outline"
                    className={arm === v.id ? "border-2! font-semibold!" : ""}
                    aria-label={`Restore the copy from ${when(v.at)}`}
                    onClick={async () => {
                      if (arm !== v.id) return setArm(v.id);
                      setArm(null);
                      const ok = await restoreVersion(v.id);
                      setMsg(ok ? `Restored the copy from ${when(v.at)}.` : "Restore failed — nothing was changed.");
                      if (ok) void load();
                    }}
                  >
                    {arm === v.id ? "Press again to restore" : "Restore"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {/* M14 stage 1 — the new tables run beside the save; this says
              whether they agree with it. */}
          <div className="savetables border-t border-(color:--line) pt-3 text-[13px]">
            <div className="font-semibold">Database tables</div>
            {tables === "loading" ? (
              <p className="m-0">Checking…</p>
            ) : tables === null ? (
              <p className="m-0">Not set up on this database yet — your save is unaffected.</p>
            ) : (
              <>
                <p className="m-0">
                  {tables.saves} save{tables.saves === 1 ? "" : "s"}, {tables.islands} island
                  {tables.islands === 1 ? "" : "s"} and {tables.tasks} task{tables.tasks === 1 ? "" : "s"} —{" "}
                  {tables.ok ? "in step with your save." : <b>not in step with your save.</b>}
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
                    <Button variant="outline" className="mt-2" onClick={() => void checkTables(true)}>
                      Copy the save into the tables
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
