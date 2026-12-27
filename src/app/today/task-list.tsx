import Link from "next/link";
import { AgendaRows } from "./agenda-rows";
import { BookOpen, Headphones, Languages, PenLine, ChevronDown, Brain, ClipboardCheck, CheckCircle2, Clock, Lock, PauseCircle } from "lucide-react";
import { cn, minutesLabel } from "@/lib/utils";
import { PRIORITY_LABELS, SKILL_LABELS, type Skill, type TaskPriority } from "@/domain/types";

interface TaskItem {
  id: string;
  title: string;
  rationale: string;
  carryover: boolean;
  drillId?: string;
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
  paused?: boolean;
  earlier?: { href: string; minutes: number }[];
  canonicalDuplicate: boolean;
}

const STATUS_ORDER = { in_progress: 0, pending: 1, completed: 2, skipped: 3 } as const;

export function TaskList({ tasks, nextTaskId }: { tasks: TaskItem[]; nextTaskId: string | null }) {
  const order = (task: TaskItem) => task.id === nextTaskId ? -1 : STATUS_ORDER[task.status];
  const ordered = [...tasks].sort((a, b) => order(a) - order(b));

  return (
    <AgendaRows>
      {ordered.map((task) => {
        const complete = task.status === "completed";
        const skipped = task.status === "skipped";
        const next = task.id === nextTaskId;
        const showReason = task.carryover || task.paused || task.isReadingRetest || task.kind === "review"
          || task.status === "in_progress" || task.canonicalDuplicate || !task.contentReady || skipped;
        const vocabulary = task.drillId === "recall" || task.kind === "vocabulary_recall";
        const SkillIcon = vocabulary ? Brain : task.drillId === "correction" ? ClipboardCheck
          : task.skill === "reading" ? BookOpen : task.skill === "listening" ? Headphones
          : task.skill === "writing" ? PenLine : Languages;
        const Icon = task.paused ? PauseCircle : complete ? CheckCircle2 : task.contentReady || skipped ? SkillIcon : Lock;

        return (
          <li
            key={task.id}
            data-task={task.id}
            aria-current={next ? "step" : undefined}
            className={cn(
              "flex items-start gap-2 px-4 py-4 transition-colors last:rounded-b-md sm:gap-3 sm:px-6",
              next && "bg-accent-soft/35",
              !complete && task.contentReady && !skipped && !task.canonicalDuplicate && "focus-within:bg-accent-soft/60 hover:bg-accent-soft/60",
            )}
          >
            <span className="track-glyph task-icon" data-track={vocabulary ? "vocabulary" : task.skill} aria-hidden>
              <Icon className="size-5" />
            </span>

            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className={cn("text-[15px] font-semibold", complete ? "text-content-soft" : "text-content")}>
                  {task.title}
                </p>
                {!complete && !skipped ? <PriorityTag priority={task.priority} /> : null}
                <span className="text-[11px] text-content-faint">{task.kind === "guided_drill" ? "自备材料" : vocabulary ? "词汇" : SKILL_LABELS[task.skill]}</span>
                {task.isRealPaperReading ? (
                  <span className="rounded-sm border border-accent/20 bg-accent-soft px-1.5 py-px text-[11px] font-medium text-accent">
                    真实历年真题
                  </span>
                ) : null}
              </div>

              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-[13px] leading-relaxed text-content-soft">
                {task.estimatedMinutes !== null && !task.title.includes(minutesLabel(task.estimatedMinutes)) && (
                  <span className="whitespace-nowrap">
                    <Clock className="mr-1 inline size-3 align-[-1px]" aria-hidden />
                    {!!task.earlier?.length && (complete ? "本段 " : "接下来 ")}
                    {minutesLabel(task.estimatedMinutes)}
                  </span>
                )}
                {complete ? <span>{doneCopy(task)}</span> : showReason ? (
                  <span>{task.rationale}</span>
                ) : (
                  <details className="group min-w-0">
                    <summary className="flex min-h-8 w-fit cursor-pointer list-none items-center gap-1 text-content-soft hover:text-accent">
                      任务说明
                      <ChevronDown aria-hidden className="size-3.5 group-open:rotate-180 motion-safe:transition-transform" />
                    </summary>
                    <p className="pb-2">{task.rationale}</p>
                  </details>
                )}
              </div>

              {!!task.earlier?.length && (
                <details className="mt-1 text-[13px]">
                  <summary className="cursor-pointer py-2 text-content-soft">
                    前 {task.earlier.length} 段 · 已用 {minutesLabel(task.earlier.reduce((sum, row) => sum + row.minutes, 0))}
                  </summary>
                  <div className="flex flex-wrap gap-x-3">
                    {task.earlier.map((row, i) => (
                      <Link key={row.href} className="inline-flex min-h-10 items-center text-accent hover:underline" href={row.href}>
                        第 {i + 1} 段 · {minutesLabel(row.minutes)}
                      </Link>
                    ))}
                  </div>
                </details>
              )}
              {!task.contentReady && task.pendingReason && !complete && !skipped ? (
                <p className="mt-1.5 rounded-sm border border-warn/25 bg-warn-soft px-2 py-1.5 text-[12px] leading-relaxed text-warn">
                  {task.pendingReason}
                </p>
              ) : null}
            </div>

            <div className="shrink-0 self-center">
              {complete && (task.kind === "guided_drill" || task.kind === "vocabulary_recall") ? (
                <Link className="inline-flex min-h-11 items-center text-[13px] font-medium text-accent hover:underline"
                  href={task.href}>{task.paused ? "查看停点" : "回看记录"}</Link>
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
    </AgendaRows>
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
  if (task.paused) return "有余量时可从停点继续。";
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
