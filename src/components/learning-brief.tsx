import Link from "@/components/ui/study-link";
import { ArrowRight, BookOpenCheck, NotebookTabs } from "lucide-react";
import type { getRecallSummary } from "@/services/drill-reminders";
import type { PaperGuidance } from "@/services/paper-practice";
import { formatDisplayDate } from "@/lib/date";
import { Panel } from "./ui/panel";

type RecallSummary = ReturnType<typeof getRecallSummary>;

export function RecallLink({ summary }: { summary: RecallSummary }) {
  if (!summary.total) return null;
  return (
    <Link href="/review#notes" className="group flex min-h-14 items-center gap-3 rounded-md border border-edge bg-surface-raised px-4 py-3 text-sm transition-colors hover:border-accent/40 hover:bg-accent-soft">
      <NotebookTabs aria-hidden className="size-5 shrink-0 text-accent" />
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <span className="font-medium text-content">复习笔记{summary.due ? ` · 到期 ${summary.due} 条` : ""}</span>
        <span className="text-[13px] text-content-soft">
          {summary.overdue ? `其中 ${summary.overdue} 条逾期，可分批复做` : summary.due ? "先回忆，再看原记录" :
            summary.nextOn ? `下次在 ${formatDisplayDate(summary.nextOn)}` : "三轮核对已完成"}
        </span>
      </span>
      <ArrowRight aria-hidden className="size-4 shrink-0 text-accent motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
    </Link>
  );
}

export function PaperTip({ tip }: { tip: PaperGuidance }) {
  return (
    <Panel className="min-w-0 [overflow-wrap:anywhere]">
      <h2 className="flex items-center gap-2 text-base font-semibold text-content">
        <BookOpenCheck className="size-5 shrink-0 text-accent" aria-hidden />纸质练习建议
      </h2>
      <p className="mt-3 text-sm font-medium text-content">{tip.title}</p>
      <p className="mt-1 text-[13px] leading-relaxed text-content-soft">{tip.evidence}</p>
      <p className="mt-2 text-sm leading-relaxed text-content">{tip.action}</p>
      <Link href={`/practice/coach/${tip.lessonId}`} className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-accent hover:underline">
        练对应短课 <ArrowRight aria-hidden className="size-4" />
      </Link>
    </Panel>
  );
}

export function RecallProgress({ summary }: { summary: RecallSummary }) {
  if (!summary.total) return null;
  const stages = [
    ["复习笔记", summary.total], ["完成三轮", summary.complete],
    ["换题答对", summary.verified], ["14 天后再答对", summary.retained],
  ] as const;
  return (
    <Panel aria-label="跨阶段复习" className="min-w-0 sm:p-6">
      <h2 className="text-base font-semibold text-content">跨阶段复习</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-content-soft">
        汇总历轮选入复习的笔记。{summary.archived ? `另有 ${summary.archived} 条只存档，未计入下列数字。` : ""}三轮核对只记录复习进度，换题和间隔复测由你对照答案确认。各栏逐级包含，不能相加或折算分数。
      </p>
      <dl className="my-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stages.map(([label, count]) => (
          <div key={label} className="rounded-md bg-accent-soft px-3.5 py-3">
            <dt className="text-[13px] text-content-soft">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-content">{count}</dd>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-accent/10" aria-hidden>
              <div className="h-full rounded-full bg-accent" style={{ width: `${100 * count / summary.total}%` }} />
            </div>
          </div>
        ))}
      </dl>
      {summary.retrying ? <p className="mb-3 text-sm text-content-soft">上次没想起来的 {summary.retrying} 条已排回第一轮，仍计在训练笔记里。</p> : null}
      <RecallLink summary={summary} />
    </Panel>
  );
}
