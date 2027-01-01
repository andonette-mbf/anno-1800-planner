import { useEffect, useRef, useState } from "react";
import { GROW_NOTE } from "@/lib/progression";
import { isAutoTask, taskIsle } from "@/lib/autotasks";
import { useCompanion, type QuestItem } from "@/lib/store";
import { Button } from "./ui/button";

// Report only what the store actually queued for this click. Unlock names
// alone don't account for imports, existing buildings or skipped goods.
export function useMilestonePrompt() {
  const { data, game, saveId, toggleQuest } = useCompanion();
  const { quests } = data;
  const scope = JSON.stringify([game, saveId]);
  const pending = useRef<{ scope: string; title: string; before: QuestItem[] } | null>(null);
  const [notice, setNotice] = useState<{ scope: string; title: string; tasks: string[] }>();
  const complete = (i: number, built?: number) => {
    const q = quests[i];
    if (q.note?.startsWith(GROW_NOTE)) {
      pending.current = { scope, title: q.t.replace(": reach ", " reached "), before: quests };
    }
    toggleQuest(i, true, built);
  };
  useEffect(() => {
    const clicked = pending.current;
    if (!clicked || clicked.before === quests) return;
    pending.current = null;
    if (clicked.scope !== scope) return;
    const old = new Set(clicked.before.filter(q => !q.done).map(q => q.t));
    const tasks = quests.filter(q => isAutoTask(q) && !q.w && !q.note?.startsWith(GROW_NOTE) && !old.has(q.t));
    setNotice({ scope, title: clicked.title, tasks: tasks.map(q => q.t) });
  }, [scope, quests]);

  const prompt = (ready: { q: QuestItem; i: number }[], show: (index: number) => void) => {
    if (!notice || notice.scope !== scope) return null;
    const added = ready.filter(({ q }) => notice.tasks.includes(q.t));
    if (!added.length) return null;
    const labels = added.map(({ q }) => {
      const island = taskIsle(data, q);
      return island && notice.title.startsWith(island + " reached ") ? q.t.slice(island.length + 2) : q.t;
    });
    return <div className="flex flex-wrap items-center gap-2 bg-muted rounded-md p-3 text-sm mb-2">
      <div role="status" className="flex-1 min-w-40">
        <strong>{notice.title}</strong>
        <div>Added to Tasks · {labels.join(" · ")}</div>
      </div>
      <Button variant="outline" onClick={() => show(added[0].i)}>Show tasks</Button>
      <Button variant="ghost" aria-label="Dismiss milestone update" onClick={() => setNotice(undefined)}>✕</Button>
    </div>;
  };
  return { complete, prompt };
}
