import { BUILD_TASK_NOTE, isAutoTask } from "@/lib/autotasks";
import { GROW_NOTE, LEAVE_NOTE } from "@/lib/progression";
import type { QuestItem } from "@/lib/store";
import { keyParts } from "@/lib/taskKey";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

const categories = {
  all: "To do",
  personal: "Personal",
  supply: "Supply",
  unlock: "Unlocks",
  growth: "Growth",
};
export type TaskFilter = keyof typeof categories;

// Prefer the stable generated key. An older save can still have only the
// original writer's note. Never infer an inventory action from typed text.
export function taskCategory(q: QuestItem): Exclude<TaskFilter, "all"> {
  if (!isAutoTask(q)) return "personal";
  const kind = keyParts(q.k)?.kind;
  if (kind === "build" || q.note === BUILD_TASK_NOTE) return "supply";
  if (kind === "grow" || kind === "leave" || q.note?.startsWith(GROW_NOTE) || q.note?.startsWith(LEAVE_NOTE))
    return "growth";
  return "unlock";
}

export function TaskFilters({ tasks, selected, select, query, search }: {
  tasks: { q: QuestItem }[];
  selected: TaskFilter;
  select: (filter: TaskFilter) => void;
  query: string;
  search: (value: string) => void;
}) {
  const counts = { all: tasks.length, personal: 0, supply: 0, unlock: 0, growth: 0 };
  for (const { q } of tasks) counts[taskCategory(q)]++;
  return (
    <div className="taskFilters" role="group" aria-label="Filter to-do list">
      <div className="taskTypes">
        {(Object.keys(categories) as TaskFilter[]).map(kind =>
          kind === "all" || counts[kind] || selected === kind ? (
            <Button key={kind} variant="nav" aria-pressed={selected === kind}
              className="aria-pressed:border-foreground aria-pressed:font-bold"
              onClick={() => select(kind)}>
              {categories[kind]} <span>{counts[kind]}</span>
            </Button>
          ) : null)}
      </div>
      <Input type="search" aria-label="Search to-do list" placeholder="Search to-do list…"
        value={query} onChange={e => search(e.target.value)} />
    </div>
  );
}
