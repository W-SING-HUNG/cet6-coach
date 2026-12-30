import { isReviewDeckTask, REVIEW_MINUTES_PER_ITEM } from "@/domain/review-deck";
import { taskLabel } from "@/components/task-label";
import { MaintenancePanel } from "@/components/maintenance-panel";
import { PaperTip, RecallLink } from "@/components/learning-brief";
import { getMaintenanceView } from "@/services/maintenance";
import { getReviewLibrary, noteScheduleLabel, summarizeRecallNotes } from "@/services/drill-reminders";
import { getPaperGuidance } from "@/services/paper-practice";
import { CoachPick } from "@/components/coach-pick";
import { coachHome } from "@/services/coach";
import Link from "@/components/ui/study-link";
import { redirect } from "next/navigation";
import {
  ArrowRight, BookOpen, CalendarPlus, CalendarClock, CalendarDays, CheckCircle2, ChevronDown, Clock,
  ListChecks, Moon, NotebookPen, Play, Target, Timer, type LucideIcon,
} from "lucide-react";
import { accountsEnabled } from "@/repositories/sqlite/accounts";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getTodayView, plannedTaskHref, type TodayView } from "@/services/plan";
import { getStudyCycleView } from "@/services/study-cycle";
import { StudyCycleSummary } from "@/components/study-cycle-summary";
import { explainNoReadingTarget, firstAvailableReadingTarget } from "@/services/reading-plan";
import { todayISO, formatDisplayDate } from "@/lib/date";
import { Panel } from "@/components/ui/panel";
import { Notice } from "@/components/ui/states";
import { TaskList } from "./task-list";
import { TimeAdjuster } from "./time-adjuster";
import { timeBudget } from "./time-budget";
import { WeekPulse } from "./week-pulse";
import { cn, minutesLabel } from "@/lib/utils";
import { drillSkill, splitLabel } from "@/domain/drill-work";

export const metadata = { title: "今日" };
export const dynamic = "force-dynamic";

export default async function TodayPage() {
  const repos = await getRepositories();
  const state = getOnboardingState(repos);

  if (!state.onboarded || !state.profile) {
    redirect("/onboarding");
  }
  if (!state.skillProfile?.basedOnDiagnosticId) {
    redirect("/diagnostic");
  }

  const today = todayISO();
  const view = getTodayView(repos, state.profile.id, today);
  const cycle = getStudyCycleView(repos, state.profile.id, today);
  const maintenance = getMaintenanceView(repos, state.profile.id, today);
  if (maintenance) return (
    <div className="today-view">
      <TodayHeader view={view} />
      <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_clamp(310px,32%,380px)]">
        <MaintenancePanel view={maintenance} compact />
        <WeekPulse activity={view.recentActivity} />
      </div>
    </div>
  );
  const restDay = view.restReason !== null;
  const calendarRest = restDay && view.restReason !== "no-time";
  const lunarNewYear = view.restReason === "lunar-new-year";
  const nextStudyDay = cycle?.calendar.days.find((day) => day.date > today && day.availableMinutes > 0);
  const restMessage = restDay && cycle?.calendar.state === "active"
    ? (lunarNewYear ? "今天是大年初一，安心过年。" : "已完成的训练都会保留。") +
      (nextStudyDay
        ? `下次学习在 ${formatDisplayDate(nextStudyDay.date)}，到时按当天的时间继续。`
        : "本轮已没有后续学习日。截止后可以在阶段计划里查看小结。")
    : undefined;
  const needsReadingGuide = !cycle?.intensive && !restDay && !view.cyclePause && !view.hasPrimaryReadingTarget;
  const usePaper = needsReadingGuide && accountsEnabled() && repos.papers.listPapers().length === 0;
  const noReadingReason = needsReadingGuide && !usePaper && !firstAvailableReadingTarget(repos, state.profile.id)
    ? explainNoReadingTarget(repos, state.profile.id)
    : null;

  const showBrief = !restDay && !view.cyclePause && view.nextTask?.task.contentRef?.contentId !== "mock";
  const notes = showBrief || view.tasks.some(item => item.task.contentRef?.notePlan)
    ? getReviewLibrary(repos, state.profile.id, today) : [];
  const schedules = new Map(notes.filter(note => note.date === today).map(note => [note.id, noteScheduleLabel(note, today)]));
  const recall = showBrief ? summarizeRecallNotes(notes, today) : null;
  const showExtra = showBrief && view.availableMinutes - view.completedMinutes >= 3;
  const tip = showExtra && !recall?.due ? getPaperGuidance(repos, state.profile.id, today) : null;
  const allowTimeChange = !lunarNewYear && !view.cyclePause;

  return (
    <div className="today-view">
      <TodayHeader view={view} />

      <div className="today-grid">
        <div className="min-w-0">
          <section aria-label="接下来做什么" aria-live="polite">
            <PrimaryAction view={view} restMessage={restMessage} />
          </section>
        </div>

        <div className="today-side">
          {allowTimeChange ? (
            <aside aria-label="今日时间设置" className="min-w-0">
              {calendarRest ? (
                <Panel>
                  <Link href="/settings#study-weekly-rest" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-accent hover:underline">
                    设置学习时间和休息日 <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                  <details className="group mt-2 border-t border-edge pt-2">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-medium text-content">
                      今天想学一会儿
                      <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
                    </summary>
                    <TodayTime view={view} intensive={Boolean(cycle?.intensive)} embedded />
                  </details>
                </Panel>
              ) : (
                <TodayTime view={view} intensive={Boolean(cycle?.intensive)} />
              )}
            </aside>
          ) : null}
          <section className="min-w-0 max-lg:order-last" aria-label="近 7 天">
            <WeekPulse activity={view.recentActivity} />
          </section>
          {usePaper && showExtra ? (
            <Panel className="min-w-0 max-lg:order-last">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-content">
                <BookOpen className="size-4 shrink-0 text-accent" aria-hidden />
                阅读怎么练
              </h2>
              <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
                时间短可以先练两题。用纸质真题时，先独立作答，再圈出原文里支持答案的那句话。
              </p>
              <div className="mt-1 flex flex-wrap gap-x-5 text-sm font-medium text-accent">
                <Link href="/practice/coach?track=reading" className="inline-flex min-h-11 items-center hover:underline">练阅读短课</Link>
                <Link href="/practice/papers" className="inline-flex min-h-11 items-center hover:underline">用纸质真题</Link>
              </div>
            </Panel>
          ) : noReadingReason ? (
            <Panel className="min-w-0 max-lg:order-last">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-content">
                <BookOpen className="size-4 shrink-0 text-accent" aria-hidden />
                暂时没有可训练的阅读大题
              </h2>
              <p className="mt-2 text-[13px] leading-relaxed text-content-soft">{noReadingReason}</p>
              <Link href="/practice/papers" className="mt-2 inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-accent hover:underline">
                查看真题库 <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Panel>
          ) : null}
        </div>

        <div className="min-w-0 space-y-4 empty:hidden sm:space-y-5 lg:col-start-1">
          {!restDay ? view.warnings.map((warning) => (
            <Notice key={warning} tone="warn">{warning}</Notice>
          )) : null}
          {recall?.due ? <RecallLink summary={recall} /> : null}
          {view.tasks.length > 0 ? <DailyTasks view={view} schedules={schedules} /> : null}
          {!cycle && !restDay && <StartPlan />}
          {cycle || restDay ? <StudyCycleSummary cycle={cycle} resting={restDay} /> : null}
          {tip ? <PaperTip tip={tip} /> : showExtra && !recall?.due ? (
            <CoachPick home={coachHome(repos, state.profile.id, today, state.skillProfile)} source="today" />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function StartPlan() {
  return (
    <Link href="/plan" className="plan-invite">
      <CalendarPlus aria-hidden size={21} />
      <span>
        <strong>制定阶段计划</strong>
        <span>选择寒假强化或四周阅读，提前排好学习日、休息日和真题练习。</span>
      </span>
      <ArrowRight size={18} aria-hidden />
    </Link>
  );
}

function DailyTasks({ view, schedules }: { view: TodayView; schedules: Map<string, string> }) {
  const budget = timeBudget(view);
  const minutes = budget.limited ? `还可用 ${minutesLabel(budget.left)}`
    : view.completedMinutes > 0 ? `已用约 ${minutesLabel(view.completedMinutes)}` : `预计 ${minutesLabel(view.plannedMinutes)}`;
  const earlier = view.tasks.filter(t => t.task.contentRef?.resume && !t.waitingToResume);
  const visible = view.tasks.filter(t => !t.task.contentRef?.resume || t.waitingToResume);
  return (
    <Panel className="task-agenda px-0 py-0 sm:px-0 sm:py-0">
      <div className="agenda-heading">
        <h2 className="flex items-center gap-2 text-base font-semibold text-content">
          <ListChecks aria-hidden className="size-5 text-accent" />今天的任务
        </h2>
        <div className="agenda-summary tabular">
          <span>{minutes}</span>
          {view.totalCount > 0 && (
            <span className="agenda-count" role="progressbar" aria-label="今日任务完成进度"
              aria-valuemin={0} aria-valuenow={view.completedCount} aria-valuemax={view.totalCount}
              aria-valuetext={`已完成 ${view.completedCount} 项，共 ${view.totalCount} 项`}>
              <svg aria-hidden viewBox="0 0 44 44" fill="none" strokeWidth="4">
                <circle cx="22" cy="22" r="19" className="stroke-edge" />
                <circle cx="22" cy="22" r="19" pathLength="1" strokeDasharray="1" strokeLinecap="round"
                  strokeDashoffset={1 - view.progress} className="stroke-accent transition-[stroke-dashoffset] duration-500" />
              </svg>
              已完成 {view.completedCount} / {view.totalCount}
            </span>
          )}
        </div>
      </div>
      <TaskList
        limited={budget.limited}
        nextTaskId={view.nextTask?.task.id ?? null}
        tasks={visible.map((item) => ({
          id: item.task.id,
          title: item.displayTitle,
          schedule: schedules.get(item.task.id),
          rationale: item.task.rationale,
          carryover: item.task.title.startsWith("补做：") || Boolean(item.task.contentRef?.continuation),
          drillId: item.task.kind === "guided_drill" ? item.task.contentRef?.contentId : undefined,
          priority: item.task.priority,
          skill: item.task.skill,
          kind: item.task.kind,
          status: item.task.status,
          estimatedMinutes: item.displayMinutes,
          contentReady: item.contentReady,
          pendingReason: item.contentPendingReason,
          canonicalDuplicate: item.canonicalDuplicate,
          href: plannedTaskHref(item),
          isRealPaperReading: item.isRealPaperReading,
          isReadingRetest: item.task.contentRef?.contentType === "reading_retest",
          paused: item.waitingToResume,
          earlier: item.task.contentRef?.continuation ? earlier
            .filter(t => t.task.contentRef?.contentId === item.task.contentRef?.contentId)
            .map(t => ({ href: plannedTaskHref(t), minutes: t.displayMinutes ?? 0 })) : [],
        }))}
      />
    </Panel>
  );
}

function TodayTime({ view, intensive, embedded }: { view: TodayView; intensive: boolean; embedded?: boolean }) {
  return (
    <TimeAdjuster
      embedded={embedded}
      date={view.date}
      intensive={intensive}
      availableMinutes={view.availableMinutes}
      regularMinutes={view.regularMinutes}
      started={view.tasks.flatMap(({ task }) => task.status === "in_progress"
        ? [{ id: task.id, title: task.title, minutes: task.estimatedMinutes,
            canResumeLater: task.kind === "guided_drill" && ["listening", "reading", "writing", "translation"].includes(task.contentRef?.contentId ?? ""),
          }]
        : [])}
      isShortDay={view.isShortDay}
      plannedMinutes={view.plannedMinutes}
      completedMinutes={view.completedMinutes}
    />
  );
}

function TodayHeader({ view }: { view: TodayView }) {
  return (
    <header className="today-heading">
      <div className="min-w-0">
        <h1>{view.examCountdownActive ? `距离考试还有 ${view.daysRemaining} 天` : "六级长期备考"}</h1>
        <p className="day-date">
          <CalendarDays aria-hidden size={15} />
          <time dateTime={view.date}>{formatDisplayDate(view.date)}</time>
          <span aria-hidden>·</span>
          <span>{view.examCountdownActive ? view.examName : "CET-6"}</span>
        </p>
      </div>
      <div className="day-metrics">
        <Target size={20} aria-hidden />
        <div>
          <strong>目标 {view.targetScore} 分</strong>
          {view.examCountdownActive ? (
            <time dateTime={view.examDate} className="tabular">{view.examDate}</time>
          ) : (
            <Link href="/settings#study-goal-mode" className="text-accent hover:underline">
              设置考试日期
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

const REST_DETAILS = {
  "lunar-new-year": "今天是大年初一，安心过年。下一个学习日打开这里，新的安排就会出现。",
  "scheduled-rest": "今天是你提前留出的休息日。下一个学习日，系统会按那天的时间安排练习和错题复做。",
  "weekly-rest": "今天是每周休息日。下一个学习日打开这里，跟着当天的安排继续。",
  "regular-rest": "你把今天这类日子的常规学习时间设为了 0 分钟。下一个学习日按当天的安排继续。",
  "no-time": "今天可以安心去忙。下一个学习日，系统会按那天的时间重新安排，原来的学习记录会保留。",
} satisfies Record<NonNullable<TodayView["restReason"]>, string>;

function DayMessage({ icon: Icon, title, children }: {
  icon: LucideIcon;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Panel className="today-hero day-message sm:px-7 sm:py-7">
      <span aria-hidden className={cn("grid size-11 shrink-0 place-items-center rounded-2xl",
        Icon === Moon ? "bg-[#fff1db] text-[#b26411]" : "bg-accent-soft text-accent")}>
        <Icon className="size-6" />
      </span>
      <div className="min-w-0">
        <h2 className="text-xl font-semibold text-content">{title}</h2>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-content-soft">{children}</p>
      </div>
    </Panel>
  );
}

function PrimaryAction({ view, restMessage }: { view: TodayView; restMessage?: string }) {
  if (view.cyclePause === "canceled") {
    return (
      <DayMessage icon={CalendarClock} title="原定的开始日期已赶不上考期">
        已暂停自动安排。可以在阶段计划里重新选日期，已有训练记录会保留。
      </DayMessage>
    );
  }
  if (view.cyclePause && !view.restReason) {
    return (
      <DayMessage icon={CalendarDays} title={view.cyclePause === "ended" ? "先看本轮小结，再决定下一轮" : "计划会在开始日自动排入任务"}>
        今日没有必做任务。你也可以去
        <Link href="/practice" className="mx-1 font-medium text-accent underline underline-offset-2">自选练习</Link>。
      </DayMessage>
    );
  }
  if (view.restReason) {
    return (
      <DayMessage icon={Moon} title="今天休息">
        {view.cyclePause ? "今天没有必做任务，已完成的记录会保留。" : restMessage ?? REST_DETAILS[view.restReason]}
        {view.parkedCount > 0 && <span className="mt-2 block font-medium text-accent">
          有 {view.parkedCount} 项未提交。今天在这个标签页恢复时间后可以继续。
        </span>}
      </DayMessage>
    );
  }

  const next = view.nextTask;
  if (!next) {
    const hasUnavailable = view.tasks.some((item) =>
      item.task.status === "pending" && !item.canonicalDuplicate && !item.contentReady,
    );
    const complete = view.totalCount > 0 && view.completedCount === view.totalCount;
    if (!hasUnavailable && view.tasks.some(item => item.waitingToResume)) {
      return <DayMessage icon={Moon} title="今天先到这里，进度已保存">
        {view.availableMinutes - view.completedMinutes >= 5
          ? "有时间可点「查看停点」继续，也可以等本轮下个专项日。"
          : "今天的时间已用完。可点「查看停点」回看记录，下个专项日接着练。"}
      </DayMessage>;
    }
    const doneWithAvailable = hasUnavailable && view.completedCount > 0;
    const title = complete
      ? "今日计划已完成"
      : doneWithAvailable ? "今天能做的任务都完成了" : "今天暂时没有可开始的任务";
    return (
      <DayMessage icon={complete || doneWithAvailable ? CheckCircle2 : Timer} title={title}>
        {complete
          ? "现在可以收工。已经记录的错题到了复做日期，会和新练习一起按当天时间安排。"
          : hasUnavailable
            ? "有些练习暂时缺少可用材料，原因和处理办法写在对应任务下面。"
            : "当前时间内暂时排不下可用练习。今天时间充裕的话，可以加一点时间，让计划重新安排。"}
      </DayMessage>
    );
  }

  const mock = next.task.kind === "guided_drill" && next.task.contentRef?.contentId === "mock";
  const title = mock ? next.displayTitle.replace("全套真题限时模考", "整卷模考")
    : taskLabel(next.displayTitle, next.displayMinutes);
  const isReadingRetest = next.task.contentRef?.contentType === "reading_retest";
  const continuation = next.task.contentRef?.continuation;
  const guidedSkill = next.task.kind === "guided_drill" && drillSkill(next.task.contentRef?.contentId);
  const resuming = continuation || next.task.status === "in_progress" || next.candidate?.lastRunStatus === "in_progress";
  const actionLabel = isReadingRetest
    ? "做今天的阅读错题"
    : next.isRealPaperReading
      ? resuming ? "继续真题训练" : "开始真题训练"
      : resuming ? "继续练习" : "开始练习";
  const { left: remaining } = timeBudget(view);
  const tight = next.task.status === "in_progress" && next.displayMinutes !== null && next.displayMinutes > remaining;
  const batch = Math.floor(remaining / REVIEW_MINUTES_PER_ITEM);
  const instructions = isReviewDeckTask(next.task)
    ? tight
      ? (batch ? `今天还剩 ${remaining} 分钟，先核对 ${batch} 项即可。` : "今天可以先保存已核对的项目。") + "其余留在复习队列。"
      : "先回忆，再核对。只勾选已完成的项目，其余会留在复习队列。"
    : tight && guidedSkill
      ? remaining ? `今天还剩 ${remaining} 分钟，选一小段接着练。结束前保存停点。` : "今天的时间已经用完，可以先保存停点。"
    : tight && (next.task.kind === "writing_drill" || next.task.kind === "translation_drill")
      ? remaining ? `今天还可用 ${minutesLabel(remaining)}，先写完一句。离开前下载原稿。`
        : "今天的时间已用完。离开前下载原稿，提交后才计入学习记录。"
    : tight && !mock
      ? remaining ? `今天还可用 ${minutesLabel(remaining)}，先做一小段。稍后回到这个标签页继续。`
        : "今天的时间已用完。离开前请核对并提交已完成的内容。"
    : next.task.kind === "guided_drill"
    ? mock
      ? "备好整套新卷和配套音频，严格计时。做完再核对答案，记录成绩。"
      : next.task.rationale
    : isReadingRetest
    ? "先独立作答再看答案。做完这组题后，系统会按作答结果安排下次复做。"
    : next.isRealPaperReading
      ? "按题目要求作答，交卷后核对答案，再回到今日继续。"
      : next.task.kind === "translation_drill"
        ? "独立翻译后，核对漏译和误译。离开前下载原稿。"
        : next.task.kind === "writing_drill"
          ? "先列提纲，再计时写作。完成后自查，下载原稿留给老师复核。"
          : next.task.kind === "vocabulary_recall"
            ? "先看例句选词，提交后核对词义和搭配。没把握的词可以留空。"
            : "做完后提交，先看反馈，再回到今日继续。";

  return (
    <Panel className="today-hero sm:px-7 sm:py-7">
      <div className="task-heading">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-content-soft">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-[#ffdfb1] px-2.5 py-1 font-semibold text-[#804015]">
            <Play className="size-3 fill-current" aria-hidden />下一步
          </p>
          {next.displayMinutes !== null && !title.includes(minutesLabel(next.displayMinutes)) ? (
            <span className="inline-flex items-center gap-1.5"><Clock className="size-4" aria-hidden />{tight ? "原计划 " : "约 "}{minutesLabel(next.displayMinutes)}</span>
          ) : null}
          {next.candidate ? <span>{next.candidate.questionCount} 题</span> : null}
          {next.task.kind === "guided_drill" && !mock ? (
            <span className={cn("items-center gap-1.5", guidedSkill ? "hidden md:inline-flex" : "inline-flex")}>
              <NotebookPen className="size-4" aria-hidden />自备材料
            </span>
          ) : null}
          {next.isRealPaperReading ? (
            <span className="font-medium text-accent">真实历年真题</span>
          ) : null}
        </div>
        <h2 className="mt-4 text-xl leading-snug font-semibold text-content [overflow-wrap:anywhere] sm:text-[23px]">
          {title}
        </h2>
      </div>
      {guidedSkill && !tight && <p className="mt-2 text-sm font-medium text-accent">
        {splitLabel(next.task.estimatedMinutes, continuation?.stage === "review")}
      </p>}
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-content-soft [overflow-wrap:anywhere]">{instructions}</p>
      {guidedSkill && !tight && <p className="mt-2 text-[13px] leading-relaxed text-content-soft">准备纸质卷或瑞斯拜讲义。中途可保存停点。</p>}
      <Link
        href={plannedTaskHref(next)}
        className="group coach-button mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-sm bg-accent px-6 text-[15px] font-medium text-surface-raised transition-colors hover:bg-accent-hover sm:w-auto sm:min-w-36"
      >
        {actionLabel} <ArrowRight className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" aria-hidden />
      </Link>
    </Panel>
  );
}
