"use client";
import React, { useCallback, useEffect, useState } from "react";
import { CalcState } from "@/lib/engine";
import { GAMES } from "@/lib/games";
import { useAuth } from "@/lib/store";
import { Input } from "../ui/input";
import { Button } from "../ui/button";

interface PlanRow {
  id: string;
  name: string;
  data: CalcState;
  createdAt: number;
}

export function SavedPlans({
  st,
  loadState,
}: {
  st: CalcState;
  loadState: (st: CalcState) => void;
}) {
  const { status, db } = useAuth();
  const [plans, setPlans] = useState<PlanRow[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/plans");
      if (!r.ok) return;
      const j = await r.json();
      setPlans(j.plans);
    } catch {}
  }, []);

  useEffect(() => {
    if (status === "authed") refresh();
    else setPlans(null);
  }, [status, refresh]);

  if (!db || status === "off" || status === "loading") return null;

  // Plans live in one table across both games, so the list is filtered to the
  // one you're in — a 1800 plan's good ids mean nothing in Rome. Rows saved
  // before M10 have no marker and are 1800's, which is what they were.
  const game = st.game ?? "anno1800";
  const mine = plans?.filter((p) => (p.data?.game ?? "anno1800") === game) ?? null;

  return (
    <div className="settings">
      <div className="setrow">
        <span>💾 Saved plans</span>
        {status !== "authed" && <span className="muted">sign in to save</span>}
      </div>
      {status === "authed" && (
        <>
          <div className="plrow">
            <Input
              placeholder="Name this plan…"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
            />
            <Button variant="outline" className="linkbtn" disabled={busy} onClick={save}>
              Save
            </Button>
          </div>
          {mine === null ? (
            <div className="note">Loading plans…</div>
          ) : mine.length ? (
            mine.map((p) => (
              <div className="plitem" key={p.id}>
                <Button className="min-w-0 flex-1 text-left wrap-anywhere"
                  title="Load this plan"
                  onClick={() => loadState(p.data)}
                >
                  {p.name}
                </Button>
                <Button variant="ghost"
                  className="plx"
                  aria-label={`Delete ${p.name}`}
                  title="Delete plan"
                  onClick={async () => {
                    await fetch(`/api/plans?id=${encodeURIComponent(p.id)}`, { method: "DELETE" });
                    refresh();
                  }}
                >
                  ✕
                </Button>
              </div>
            ))
          ) : (
            <div className="note">
              No saved {GAMES.find((g) => g.id === game)?.label ?? ""} plans yet — name the current
              setup and hit Save.
            </div>
          )}
        </>
      )}
    </div>
  );

  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await fetch("/api/plans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), data: st }),
      });
      setName("");
      await refresh();
    } finally {
      setBusy(false);
    }
  }
}
