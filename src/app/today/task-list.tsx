import Link from "next/link";
import { CheckCircle2, Circle, CirclePlay, Clock, Lock } from "lucide-react";
import { cn, minutesLabel } from "@/lib/utils";
import { PRIORITY_LABELS, SKILL_LABELS, type Skill, type TaskPriority } from "@/domain/types";

interface TaskItem {
  id: string;
  title: string;
  rationale: string;
  priority: TaskPriority;
  skill: Skill;
  kind: string;
  status: "pending" | "in_progress" | "completed" | "skipped";
  estimatedMinutes: number | null;
  contentReady: boolean;
  pendingReason: string | null;
  href: string;
  isRealPaperReading: boolean;
  isReadingRetest: boolean;
  canonicalDuplicate: boolean;
}

const STATUS_ORDER = { in_progress: 0, pending: 1, completed: 2, skipped: 3 } as const;

export function TaskList({ tasks, nextTaskId }: { tasks: TaskItem[]; nextTaskId: string | null }) {
  const order = (task: TaskItem) => task.id === nextTaskId ? -1 : STATUS_ORDER[task.status];
  const ordered = [...tasks].sort((a, b) => order(a) - order(b));

  return (
    <ol className="divide-y divide-edge">
      {ordered.map((task) => {
        const complete = task.status === "completed";
        const skipped = task.status === "skipped";
        const next = task.id === nextTaskId;

        return (
          <li
            key={task.id}
            aria-current={next ? "step" : undefined}
            className={cn(
              "flex items-start gap-2 px-4 py-4 transition-colors last:rounded-b-md sm:gap-3 sm:px-6",
              next && "bg-accent-soft/35",
              !complete && task.contentReady && !skipped && !task.canonicalDuplicate && "focus-within:bg-accent-soft/60 hover:bg-accent-soft/60",
            )}
          >
            <span className="mt-0.5 hidden shrink-0 min-[375px]:block" aria-hidden="true">
              {complete ? (
                <CheckCircle2 className="size-[18px] text-succ" />
              ) : next ? (
                <CirclePlay className="size-[18px] text-accent" />
              ) : task.contentReady || skipped ? (
                <Circle className="size-[18px] text-edge-strong" />
              ) : (
                <Lock className="size-[18px] text-warn/70" />
              )}
            </span>

            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className={cn("text-[15px] font-semibold", complete ? "text-content-soft" : "text-content")}>
                  {task.title}
                </p>
                {!complete && !skipped ? <PriorityTag priority={task.priority} /> : null}
                <span className="text-[11px] text-content-faint">{task.kind === "guided_drill" ? "自备材料" : SKILL_LABELS[task.skill]}</span>
                {task.isRealPaperReading ? (
                  <span className="rounded-sm border border-accent/20 bg-accent-soft px-1.5 py-px text-[11px] font-medium text-accent">
                    真实历年真题
                  </span>
                ) : null}
              </div>

              <p className="mt-1.5 text-[13px] leading-relaxed text-content-faint">
                {task.estimatedMinutes !== null && !task.title.includes(minutesLabel(task.estimatedMinutes)) ? (
                  <>
                    <Clock className="mr-1 inline size-3 align-[-1px]" aria-hidden="true" />
                    {minutesLabel(task.estimatedMinutes)}
                    <span className="mx-1.5">·</span>
                  </>
                ) : null}
                <span className={complete ? "text-content-faint" : "text-content-soft"}>
                  {complete ? doneCopy(task) : task.rationale}
                </span>
              </p>

              {!task.contentReady && task.pendingReason && !complete && !skipped ? (
                <p className="mt-1.5 rounded-sm border border-warn/25 bg-warn-soft px-2 py-1.5 text-[12px] leading-relaxed text-warn">
                  {task.pendingReason}
                </p>
              ) : null}
            </div>

            <div className="shrink-0 self-center">
              {complete && task.kind === "guided_drill" ? (
                <Link className="inline-flex min-h-10 items-center text-[13px] font-medium text-accent hover:underline"
                  href={task.href}>回看记录</Link>
              ) : complete ? (
                <span className="rounded-sm bg-succ/10 px-2 py-1 text-xs font-medium text-succ">
                  已完成
                </span>
              ) : skipped ? (
                <span className="text-[11px] text-content-faint">已跳过</span>
              ) : !task.contentReady ? (
                <span className="rounded-sm border border-warn/25 bg-warn-soft px-2 py-1 text-[11px] font-medium text-warn">
                  不可用
                </span>
              ) : task.canonicalDuplicate ? (
                <span className="rounded-sm border border-edge-strong bg-surface px-2 py-1 text-[11px] text-content-faint">
                  同一部分
                </span>
              ) : (
                <Link
                  href={task.href}
                  className="inline-flex min-h-10 items-center rounded-sm border border-accent/20 bg-surface-raised px-3 text-[13px] font-medium text-accent transition-colors hover:bg-accent hover:text-surface-raised"
                >
                  {task.status === "in_progress" ? "继续" : "开始"}
                </Link>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function PriorityTag({ priority }: { priority: TaskPriority }) {
  return (
    <span
      className={cn(
        "rounded-sm border px-1.5 py-px text-[11px]",
        priority === "core"
          ? "border-accent/20 bg-accent-soft text-accent"
          : priority === "recommended"
            ? "border-edge-strong text-content-soft"
            : "border-edge text-content-faint",
      )}
    >
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

function doneCopy(task: TaskItem): string {
  if (task.isReadingRetest) return "已记录复做结果。";
  const messages: Record<string, string> = {
    reading_comprehension: "已保存作答和错题。",
    vocabulary_recall: "已记录作答。",
    translation_drill: "已保存反馈。",
    writing_drill: "已保存反馈。",
    review: "已记录复习结果。",
  };
  return messages[task.kind] ?? "已保存。";
}
