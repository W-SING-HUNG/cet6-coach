import Link from "@/components/ui/study-link";
import { CalendarCheck, CircleCheck, Clock, GraduationCap, ScrollText } from "lucide-react";
import { MaintenancePanel } from "@/components/maintenance-panel";
import type { MaintenanceView } from "@/services/maintenance";
import { Panel } from "@/components/ui/panel";
import { intensiveTasks, type MockSlot } from "@/domain/intensive-plan";
import { mockStandard, SPRINT_TARGET, type MockAssessment } from "@/domain/full-mock";
import type { FullMockResult } from "@/domain/models";
import type { StudyCycleCalendar } from "@/domain/study-cycle";
import { formatDisplayDate } from "@/lib/date";

export function MockSchedule({ slots, calendar, today, results, targetScore }: {
  slots: MockSlot[];
  calendar: StudyCycleCalendar;
  today: string;
  results: FullMockResult[];
  targetScore?: number;
}) {
  const standard = mockStandard(targetScore);
  const remaining = slots.filter((slot) => !slot.recorded && slot.date).length;
  const sample = calendar.days.find((day) => day.date >= today && day.availableMinutes >= 5 &&
    !slots.some((slot) => slot.date === day.date) && !results.some((row) => row.date === day.date));
  const example = sample ? intensiveTasks({
    calendar: { ...calendar, currentPhase: calendar.phases.find((phase) =>
      phase.startOn <= sample.date && sample.date <= phase.endOn) ?? null },
    today: sample.date, budget: sample.availableMinutes, results, targetScore,
    done: [], reviews: [], readingTask: null, mock: undefined,
  }) : [];
  return (
    <Panel aria-label="整卷安排" className="mock-schedule min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg font-semibold text-content">
          <ScrollText className="size-5 text-accent" aria-hidden /> 整卷安排
        </h3>
        <Link href="/settings#study-goal-score" className="text-sm font-medium text-accent hover:underline">调整目标分数</Link>
      </div>
      <p className="tabular mt-4 rounded-sm bg-accent-soft px-3 py-2 text-sm font-semibold leading-relaxed text-accent">
        {targetScore ? `${targetScore} 分${targetScore >= SPRINT_TARGET ? "冲刺" : "目标"} · ` : ""}
        听力 {standard.listening}/25 · 阅读 {standard.reading}/30
      </p>
      <p className="mt-2 text-[13px] leading-relaxed text-content-soft">两份验收卷均需达到以上题数，作文和翻译分别复核。</p>
      <ol className="mock-dates my-3 text-sm">
        {slots.map((slot) => (
          <li key={slot.label} className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-medium text-content">
              {slot.awaitingReview ? <Clock className="size-4 text-warn" aria-hidden /> :
                slot.recorded ? <CircleCheck className="size-4 text-succ" aria-hidden /> :
                slot.date ? <CalendarCheck className="size-4 text-accent" aria-hidden /> :
                  <Clock className="size-4 text-warn" aria-hidden />}
              {slot.label}
            </span>
            <span className={slot.date ? "tabular text-content-soft" : "text-warn"}>
              {slot.awaitingReview ? "待写译复核 · " : slot.recorded ? "已登记 · " : ""}{slot.date ? formatDisplayDate(slot.date) : slot.practiceFirst ? "先练专项" : "未排入"}
            </span>
          </li>
        ))}
      </ol>
      {remaining ? (
        <p className="text-sm leading-relaxed text-content">还需准备 {remaining} 套不同的新卷、原版录音和答案。专项练习请另用其他材料。</p>
      ) : null}
      <p className="mt-1 text-[13px] leading-relaxed text-content-soft">每套预留连续 130 分钟，至少间隔 3 天。优先保留两次验收，遇休息日在同一阶段内调整。</p>
      {slots.some(slot => slot.practiceFirst) && (
        <p className="mt-2 text-sm leading-relaxed text-content">两份验收新卷同一科仍有较大缺口，暂不自动追加整卷。先按下方建议换练法，用新题验证后仍可手动登记复测。</p>
      )}
      {slots.some((slot) => slot.retry) ? (
        <p className="mt-2 text-[13px] leading-relaxed text-content-soft">请先核对已登记的成绩和写译反馈。订正后会重新判断是否需要补测，所有成绩都保留在下方。</p>
      ) : null}
      {sample && example.length ? (
        <details className="mt-4 border-t border-edge pt-2 text-sm">
          <summary className="cursor-pointer py-2 font-medium text-accent">
            {formatDisplayDate(sample.date)} · {sample.availableMinutes} 分钟学习日示例
          </summary>
          <ol className="mt-1 space-y-2 text-content-soft">
            {example.map((task) => (
              <li key={task.title} className="flex items-baseline justify-between gap-2">
                <span>{task.title}</span><span className="tabular shrink-0">{task.estimatedMinutes} 分钟</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
            按还未开练、没有到期复习的情况举例。实际任务见「今日」。每练 45 到 60 分钟建议休息 10 到 15 分钟，休息另算。
          </p>
        </details>
      ) : null}
    </Panel>
  );
}

export function TermPlan({ assessment, ended, maintenance, overdue = 0 }: {
  assessment: MockAssessment;
  ended: boolean;
  maintenance?: MaintenanceView | null;
  overdue?: number;
}) {
  if (maintenance) return <MaintenancePanel view={maintenance} />;
  return (
    <Panel aria-label="开学后怎么练" className="cycle-term space-y-2 text-sm leading-relaxed text-content-soft lg:mt-5">
      <h3 className="flex items-center gap-2 text-base font-semibold text-content">
        <GraduationCap className="size-5 text-accent" aria-hidden /> 开学后怎么练
      </h3>
      {overdue > 0 ? (
        <p>还有 <Link href="/review#notes" className="font-medium text-accent hover:underline">{overdue} 条逾期笔记</Link>。
          先独立复做并核对，再结合整卷结果判断能否减量。</p>
      ) : assessment.canReduce ? (
        <>
          <p><strong className="font-medium text-content">两份验收卷均达标，可试行减量。</strong>
            每周 2 次，每次 30 分钟，轮换听力、阅读、写作和翻译。
          </p>
          <p>建议 {assessment.reviewOn} 用一套新卷复测，考前两周再完整模拟。表现下降时恢复专项练习。</p>
        </>
      ) : assessment.ready ? (
        <p>{assessment.message}</p>
      ) : (
        <p>{ended ? "本轮尚未满足减量条件。" : "先完成两次整卷验收。"}
          如果还缺成绩或写译复核，先补齐记录。确认有缺口后，可试行每周 3 次、每次 45 分钟专项练习，两周后用新卷复测。</p>
      )}
      <p className="text-[13px]">寒假按期结束，次日起单独安排维持练习。可调整或暂停，已设考期时在考试当天停止。</p>
    </Panel>
  );
}
