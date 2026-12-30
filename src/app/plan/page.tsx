import Link from "@/components/ui/study-link";
import { redirect } from "next/navigation";
import { ArrowRight, CalendarDays, CalendarRange, Check, ChevronDown, ClipboardCheck, Flag, Route } from "lucide-react";
import { PageHeader, Panel } from "@/components/ui/panel";
import { examGapLabel } from "@/domain/study-cycle";
import { formatDisplayDate, todayISO } from "@/lib/date";
import { cn, minutesLabel, percent } from "@/lib/utils";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { cycleExamDate, getStudyCycleView, type StudyCycleView } from "@/services/study-cycle";
import type { StudyCycleSection } from "@/services/study-cycle-evidence";
import { getMaintenanceView } from "@/services/maintenance";
import { getRecallSummary } from "@/services/drill-reminders";
import { RecallLink } from "@/components/learning-brief";
import { CycleSections } from "./cycle-sections";
import { DayTime } from "./day-time";
import { StartCycle } from "./start-cycle";
import { MockSchedule, TermPlan } from "./mock-schedule";

export const dynamic = "force-dynamic";
export const metadata = { title: "六级阶段计划" };

export default async function PlanPage() {
  const repos = await getRepositories();
  const { onboarded, profile, goal } = getOnboardingState(repos);
  if (!onboarded || !profile) redirect("/onboarding");

  const today = todayISO();
  const examDate = cycleExamDate(repos, profile.id, today);
  const view = getStudyCycleView(repos, profile.id, today);
  const latest = repos.studyCycles.getLatest(profile.id);
  const canceled = latest && latest.endOn < latest.startOn;
  const maintenance = getMaintenanceView(repos, profile.id, today);
  const recall = getRecallSummary(repos, profile.id, today);
  const upcoming = view?.calendar.state === "upcoming";
  const presets = new Map(view?.intensive
    ? repos.studyCycles.listDayOverrides(profile.id, view.intensive.cycleId).map((item) => [item.date, item.minutes])
    : []);
  const futureDays = view?.intensive ? view.calendar.days
    .filter((day) => day.date > today)
    .map(({ date, availableMinutes, restReason }) => ({
      date, availableMinutes, holiday: restReason === "lunar-new-year", override: presets.get(date) ?? null,
      mock: view.intensive?.schedule.find((slot) => slot.date === date)?.label,
    })) : [];
  const setup = view?.calendar.state === "active" ? null : (
    <StartCycle
      key={upcoming ? `${view.calendar.startOn}-${view.calendar.endOn}-${view.calendar.intensiveMinutes}` : "new"}
      today={today}
      targetScore={goal?.targetScore}
      examDate={examDate}
      preferences={profile.preferences}
      todayOverride={repos.plan.getPlan(profile.id, today)?.todayMinutesOverride ?? null}
      expectedCycleId={upcoming ? latest?.id : undefined}
      expectedStartOn={upcoming ? view.calendar.startOn : undefined}
      savedOverrides={presets}
      savedMinutes={upcoming ? view.calendar.intensiveMinutes : undefined}
      savedEndOn={upcoming ? view.calendar.endOn : undefined}
    />
  );

  return (
    <div className="plan-page flex flex-col gap-4 sm:gap-5">
      <PageHeader
        title="六级阶段计划"
        aside={view?.intensive ? (
          <Link href="/plan/mocks" className="group inline-flex min-h-11 items-center gap-2 rounded-sm border border-edge bg-surface-raised px-4 text-sm font-medium text-accent transition-colors hover:border-accent">
            <ClipboardCheck className="size-4" aria-hidden />
            {upcoming ? "查看整卷验收标准" : "登记与核对整卷"}
            <ArrowRight className="size-4 transition-transform motion-safe:group-hover:translate-x-0.5" aria-hidden />
          </Link>
        ) : null}
        lead={canceled ? "原计划开始时已到考期，自动排课已暂停。请重新选一个开始日期。" :
          view ? undefined : "每天从「今日」开始。休息或漏学不延长计划。"}
      />
      {view ? (
        <>
          {maintenance && view.intensive ? (
            <TermPlan maintenance={maintenance} overdue={recall.overdue} assessment={view.intensive.assessment} ended />
          ) : null}
          <CycleStatus view={view} today={today} examDate={examDate} />
          {upcoming || futureDays.length > 0 ? (
            <div className={cn("grid gap-3", upcoming && futureDays.length > 0 && "lg:grid-cols-2 lg:has-open:grid-cols-1")}>
              {upcoming ? (
                <details className="group min-w-0 rounded-md border border-edge bg-surface-raised px-4 open:pb-4 sm:px-6">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-3 text-sm font-medium text-content hover:text-accent">
                    <CalendarRange className="size-5 shrink-0 text-accent" aria-hidden /> 调整开始日期
                    <ChevronDown className="ml-auto size-4 shrink-0 text-content-soft transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  {presets.size ? (
                    <p className="mb-3 text-sm text-warn">保存新日期会重新预约，请重新设置已调整的 {presets.size} 天。只改一天请用下方的单日设置。</p>
                  ) : null}
                  {setup}
                </details>
              ) : null}
              {view.intensive && futureDays.length ? (
                <DayTime key={view.intensive.cycleId} cycleId={view.intensive.cycleId} days={futureDays} />
              ) : null}
            </div>
          ) : null}
          {recall.total && !maintenance ? <RecallLink summary={recall} /> : null}
          {view.intensive ? (
            <CycleSections
              stages={<PhaseList view={view} />}
              mocks={
                <MockSchedule slots={view.intensive.schedule} targetScore={goal?.targetScore}
                  calendar={view.calendar} today={today} results={view.intensive.results} />
              }
              term={maintenance ? null : (
                <TermPlan overdue={recall.overdue} assessment={view.intensive.assessment} ended={view.calendar.state === "ended"} />
              )}
            />
          ) : (
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)]">
              <PhaseList view={view} />
              <ReadingComparison view={view} />
            </div>
          )}
        </>
      ) : null}
      {!upcoming && setup ? (
        <section id="start-cycle" className="scroll-mt-20">
          {view ? <h2 className="mb-4 text-lg font-semibold text-content">安排下一轮</h2> : null}
          {setup}
        </section>
      ) : null}
    </div>
  );
}

const stateLabels = { upcoming: "等待开始", active: "本轮进行中", ended: "本轮已结束" };

function CycleStatus({ view, today, examDate }: { view: StudyCycleView; today: string; examDate: string | null }) {
  const { calendar, milestones, evidence, action } = view;
  const met = milestones.filter((item) => item.status === "met").length;
  const recordedMinutes = evidence.phases.reduce((sum, phase) => sum + phase.recordedMinutes, 0);
  const currentDay = calendar.days.find((day) => day.date === today);
  const resting = currentDay?.availableMinutes === 0;
  const remainingDays = calendar.days.filter((day) => day.date >= today && day.availableMinutes > 0).length;
  const active = calendar.state === "active";
  const examGap = calendar.state !== "ended" && examGapLabel(calendar.endOn, examDate);
  const lastStudyDay = calendar.days.findLast((day) => day.date >= today && day.availableMinutes > 0);
  const hideAction = currentDay?.restReason === "lunar-new-year" || (resting && action?.href === "/today");
  const next = hideAction ? null : action ?? (active && !resting ? { href: "/today", label: "去今日计划" } : null);

  return (
    <Panel aria-labelledby="cycle-status" className="cycle-overview grid items-center gap-4 sm:p-6 lg:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2 id="cycle-status" className="flex items-center gap-2 text-xl font-semibold text-content">
            <span className="grid size-10 place-items-center rounded-md bg-accent-soft text-accent">
              <CalendarDays className="size-5" aria-hidden />
            </span>
            {stateLabels[calendar.state]}
          </h2>
          <p className="tabular text-sm text-content-soft">
            <time dateTime={calendar.startOn}>{calendar.startOn}</time> 至 <time dateTime={calendar.endOn}>{calendar.endOn}</time>
          </p>
        </div>
        {calendar.shortened ? <p className="mt-2 text-sm text-content-soft">本轮已按考期缩短为 {calendar.days.length} 天。</p> : null}
        {view.intensive ? (
          <p className="mt-2 text-sm text-content-soft">
            寒假强化 · 共 {calendar.days.length} 天 · 学习日每天 {minutesLabel(calendar.intensiveMinutes!)}
          </p>
        ) : null}
        {examGap ? <p className="mt-2 text-sm text-content-soft">{examGap}</p> : null}
        {calendar.currentPhase ? (
          <p className="mt-3 text-base font-medium text-accent">
            第 {calendar.currentPhase.number} {calendar.shortened || view.intensive ? "阶段" : "周"} · {calendar.currentPhase.label}
          </p>
        ) : null}
        {resting ? <p className="mt-2 text-sm font-medium text-content">今天休息</p> : null}
        <p className={cn("mt-2 text-sm leading-relaxed", view.risk ? "font-medium text-warn" : "text-content-soft")}>
          {view.message}
        </p>
        {next ? (
          <Link
            href={next.href}
            className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-sm bg-accent px-5 text-sm font-medium text-surface-raised hover:bg-accent-hover"
          >
            {next.label} <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
        {!active && next?.href !== "/practice" ? (
          <Link href="/practice" className="mt-2 block w-fit py-2 text-sm font-medium text-accent hover:underline">
            自选练习
          </Link>
        ) : null}
      </div>
      <dl className="grid w-full min-w-0 gap-2.5 rounded-md bg-accent-soft/70 px-4 py-4 text-[13px] text-content-soft sm:px-5 sm:text-sm">
        <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5">
          <dt className="flex items-center gap-2 font-medium text-content"><Flag aria-hidden className="size-4 text-accent" /> 已达成阶段目标</dt>
          <dd className="tabular text-xl font-semibold text-accent">{met} / {milestones.length}</dd>
          <dd aria-hidden className="col-span-2 mb-1 flex gap-1.5">
            {milestones.map((item, index) => (
              <span key={index} className={cn("h-1.5 flex-1 rounded-full", item.status === "met" ? "bg-accent" : "bg-accent/15")} />
            ))}
          </dd>
        </div>
        <div className="flex flex-wrap justify-between gap-2">
          <dt>已记录训练</dt>
          <dd className="tabular font-medium text-content">{minutesLabel(recordedMinutes)}</dd>
        </div>
        {calendar.state !== "ended" ? (
          <>
            {active ? (
              <div className="flex flex-wrap justify-between gap-2">
                <dt>离截止还有</dt>
                <dd className="tabular font-medium text-content">{calendar.daysLeft} 天（含今天）</dd>
              </div>
            ) : null}
            <div className="flex flex-wrap justify-between gap-2">
              <dt>{active ? "计划时间（含今天全天）" : "本轮可安排"}</dt>
              <dd className="tabular font-medium text-content">{remainingDays} 天 · {minutesLabel(calendar.remainingMinutes)}</dd>
            </div>
            {lastStudyDay && lastStudyDay.date !== calendar.endOn ? (
              <div className="flex flex-wrap justify-between gap-2">
                <dt>最后一个学习日</dt>
                <dd className="tabular font-medium text-content">{formatDisplayDate(lastStudyDay.date)}</dd>
              </div>
            ) : null}
          </>
        ) : null}
      </dl>
    </Panel>
  );
}

const milestoneLabels = { upcoming: "待开始", open: "进行中", met: "已达成", missed: "未达成" };

function PhaseList({ view }: { view: StudyCycleView }) {
  const { calendar, milestones, evidence } = view;
  return (
    <Panel aria-labelledby="cycle-phases" className="cycle-stages">
      <h2 id="cycle-phases" className="mb-5 flex items-center gap-2 text-lg font-semibold text-content">
        <Route className="size-5 text-accent" aria-hidden /> 阶段目标与进度
      </h2>
      <ol>
        {calendar.phases.map((phase, index) => {
          const milestone = milestones[index];
          const activity = evidence.phases[index];
          const current = calendar.currentPhase?.kind === phase.kind;
          return (
            <li key={phase.kind} className="relative pb-6 pl-11 last:pb-0 not-last:before:absolute not-last:before:inset-y-0 not-last:before:left-4 not-last:before:border-l not-last:before:border-edge" aria-current={current ? "step" : undefined}>
              <span className={cn("absolute top-0 left-0 grid size-8 place-items-center rounded-full text-sm font-semibold", current ? "bg-accent text-white ring-4 ring-accent-soft" : "bg-accent-soft text-accent")} aria-hidden>
                {milestone.status === "met" ? <Check className="size-4" /> : phase.number}
              </span>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-content">
                  第 {phase.number} {calendar.shortened || view.intensive ? "阶段" : "周"} · {phase.label}
                </h3>
                <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium",
                  milestone.status === "missed" ? "bg-warn-soft text-warn" :
                    milestone.status === "upcoming" ? "bg-surface text-content-soft" : "bg-accent-soft text-accent")}>
                  {milestoneLabels[milestone.status]}
                </span>
              </div>
              <details open={current || milestone.status === "missed"}>
                <summary className="flex min-h-11 cursor-pointer items-center gap-2 py-2 text-[13px] text-content-soft hover:text-accent">
                  <span className="tabular flex flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                    <span>{formatDisplayDate(phase.startOn)}
                      {phase.startOn !== phase.endOn && " 至 " + formatDisplayDate(phase.endOn)}
                    </span>
                    <span className="whitespace-nowrap">可用 {minutesLabel(phase.availableMinutes)}</span>
                  </span>
                  <ChevronDown size={16} className="shrink-0" aria-hidden />
                </summary>
                <p className="text-sm leading-relaxed text-content-soft">{milestone.target}</p>
                {milestone.status !== "upcoming" && (
                  <p className="mt-1 text-[13px] leading-relaxed text-content-soft">
                    {milestone.progress} · 已记录 {minutesLabel(activity.recordedMinutes)}
                  </p>
                )}
              </details>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

function ReadingComparison({ view }: { view: StudyCycleView }) {
  const { baseline, checkpoint, comparable } = view.evidence;
  const hasBaselinePhase = view.calendar.phases.some((phase) => phase.kind === "baseline");
  const hasCheckpoint = view.calendar.phases.some((phase) => phase.kind === "checkpoint");
  let summary = "摸底和复测各选一份不同试卷的同类阅读大题。两次都要首次作答并答完全部题目，才能比较。";
  if (!hasCheckpoint) {
    summary = "考期提前后没有留出复测时间。已完成的训练记录会保留，本轮无法对照。";
  } else if (comparable) {
    summary = "两次完成了不同试卷中的同类题。对照正确率和用时，看看新题上的表现。";
  } else if (baseline && checkpoint) {
    summary = "两次记录还不满足对照条件。比较时需要使用不同试卷的同类题，并且题目来源一致。";
  } else if (!hasBaselinePhase) {
    summary = "这轮只留了复测时间。选一组从未做过的阅读大题，独立答完全部题目后交卷。";
  }
  return (
    <section aria-labelledby="cycle-reading" className="min-w-0">
      <h2 id="cycle-reading" className="text-base font-semibold text-content">阅读复测</h2>
      <Panel as="div" className="mt-3">
        <p className="text-sm leading-relaxed text-content-soft">{summary}</p>
        {hasBaselinePhase ? <ReadingResult name="摸底" result={baseline} /> : null}
        {hasCheckpoint ? <ReadingResult name="复测" result={checkpoint} /> : null}
        <Link href="/progress" className="mt-3 inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-accent hover:underline">
          查看各项训练记录 <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </Panel>
    </section>
  );
}

function ReadingResult({ name, result }: { name: string; result: StudyCycleSection | null }) {
  const seconds = result?.durationSeconds;
  return (
    <div className="mt-4 border-t border-edge pt-3">
      <h3 className="text-sm font-semibold text-content">{name}</h3>
      {result ? (
        <>
          <p className="mt-1 break-words text-[13px] text-content-soft">{result.label}</p>
          <p className="tabular mt-1 text-sm font-medium text-content">
            答对 {result.correct} / {result.total} 题（{percent(result.correct / result.total)}） ·{" "}
            {seconds == null ? "未计时" : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`}
          </p>
        </>
      ) : (
        <p className="mt-1 text-sm text-content-soft">暂无符合条件的记录</p>
      )}
    </div>
  );
}
