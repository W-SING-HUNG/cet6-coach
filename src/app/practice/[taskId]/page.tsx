import { notFound, redirect } from "next/navigation";
import Link from "@/components/ui/study-link";
import { ArrowLeft, ArrowRight, BookOpenCheck } from "lucide-react";
import { taskHrefOf } from "@/domain/reading-target";
import { courseProgress } from "@/domain/course-guide";
import { todayISO } from "@/lib/date";
import { answerDraftIdentity, answerDraftSlot, getRepositories } from "@/lib/study-request";
import { getPaperGuidance } from "@/services/paper-practice";
import { getResumeOffer } from "@/services/resume-drill";
import { getOnboardingState } from "@/services/onboarding";
import { getReviewLibrary, newNoteLimit, noteScheduleLabel } from "@/services/drill-reminders";
import { drillReminders, getActiveGuidedDrill } from "@/services/guided-drill";
import { reviewItemView } from "@/services/review-deck";
import { getVocabularyRecap } from "@/services/vocabulary-recap";
import { getTaskDetail, getTaskReviewItems, resolveLegacyReadingTask } from "@/services/practice";
import { Notice } from "@/components/ui/states";
import { GuidedDrill, GuidedRecap } from "./guided-drill";
import { getContentView } from "./content-view";
import { TaskRunner } from "./task-runner";

export const metadata = { title: "训练" };
export const dynamic = "force-dynamic";

export default async function PracticeTaskPage({ params }: { params: Promise<{ taskId: string }> }) {
  const { taskId } = await params;
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const detail = getTaskDetail(repos, taskId);
  const plan = detail && repos.plan.getPlanById(detail.task.planId);
  if (!detail || !plan || plan.profileId !== state.profile.id) notFound();
  if (detail.task.status === "in_progress" && !plan.availableMinutes) redirect("/today");

  const profileId = state.profile.id;
  if (detail.task.kind === "guided_drill" || detail.task.contentRef?.contentType === "guided_drill") {
    if (detail.task.status === "completed") {
      const today = todayISO();
      const note = detail.task.contentRef?.notePlan && getReviewLibrary(repos, profileId, today).find(n => n.id === taskId);
      return (
        <GuidedRecap
          slot={await answerDraftSlot(profileId, taskId)}
          schedule={note && noteScheduleLabel(note, today)}
          task={detail.task}
          offer={detail.task.contentRef?.resume ? getResumeOffer(repos, profileId, taskId) : null}
          session={repos.records.getSessionForTask(profileId, taskId)}
        />
      );
    }
    const today = todayISO();
    const active = getActiveGuidedDrill(repos, profileId, taskId, today);
    if (!active) redirect("/today");
    const { task, kind, cycle } = active;
    const mock = kind === "mock" ? {
      today, cycleId: cycle.id, startOn: cycle.startOn, endOn: cycle.endOn,
      results: repos.studyCycles.listMocks(profileId).filter((item) => item.cycleId === cycle.id),
    } : undefined;
    const reminders = kind === "recall" ? drillReminders(repos, profileId, today) : [];
    const focus = kind === "mock" || kind === "recall" || kind === "correction"
      ? null : getPaperGuidance(repos, profileId, today, kind);
    const guidance = focus ? {
      title: focus.title, evidence: focus.evidence, action: focus.action, lessonId: focus.lessonId,
    } : undefined;
    const course = kind === "mock" || kind === "correction" || reminders.length > 0 ? undefined
      : { track: kind, progress: courseProgress(repos.records.listGuidedNotes(profileId, "0001-01-01", today), kind) };
    const identity = mock ? undefined : await answerDraftIdentity(profileId, task.id, [
      today, cycle.id, kind, task.contentRef, course?.track, reminders.map(item => [item.id, item.round]),
    ]);
    return <GuidedDrill key={identity?.revision ?? task.id} identity={identity} course={course}
      noteLimit={kind === "mock" || kind === "recall" ? undefined : newNoteLimit(repos, profileId, today)}
      task={task} kind={kind} mock={mock} reminders={reminders} guidance={guidance} />;
  }
  if (detail.task.contentRef?.contentType === "reading_retest") {
    redirect(taskHrefOf(taskId, detail.task.contentRef));
  }

  /*
   * 阅读任务的收敛出口。
   *
   * 必须在渲染任何内容之前判定 —— 否则历史计划行会在这一帧里
   * 被渲染成合成阅读页，哪怕下一秒就被重定向，那也已经晚了：
   * 页面的 HTML 一旦生成，合成篇章就已经下发过一次。
   */
  const legacyReading = resolveLegacyReadingTask(repos, profileId, detail.task);
  if (legacyReading.kind === "redirect") {
    redirect(legacyReading.href);
  }
  if (legacyReading.kind === "blocked") {
    return <UnavailableReading reason={legacyReading.reason} />;
  }

  const contentView = getContentView(detail);
  const dueItems = contentView.kind === "review" && detail.task.status !== "completed"
    ? getTaskReviewItems(repos, profileId, detail.task, todayISO()).map(reviewItemView) : [];

  return (
    <TaskRunner key={detail.task.id}
      identity={await answerDraftIdentity(profileId, taskId, [contentView, dueItems])}
      task={{
        id: detail.task.id,
        title: detail.task.title,
        kind: detail.task.kind,
        skill: detail.task.skill,
        priority: detail.task.priority,
        rationale: detail.task.rationale,
        estimatedMinutes: detail.task.estimatedMinutes,
        status: detail.task.status,
      }}
      content={contentView}
      recap={getVocabularyRecap(repos, profileId, detail)}
      unavailableReason={detail.unavailableReason}
      dueItems={dueItems}
    />
  );
}

/**
 * 阅读训练不可用状态。
 *
 * 三条出路，没有一条是死胡同：回到 Today 重排、去真题库导入/调整卷子。
 * 文案必须说清**为什么**不可用 —— 这三个原因（库为空、卷子被保留、
 * 内容升版）对用户是完全不同的事，笼统的"暂无内容"会把它们混成一件事。
 */
function UnavailableReading({ reason }: { reason: string }) {
  return (
    <div className="mx-auto max-w-2xl rounded-lg border border-edge bg-surface-raised p-5 sm:p-8">
      <Link
        href="/today"
        className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-content-soft transition-colors hover:text-accent"
      >
        <ArrowLeft className="size-3.5" />
        返回今日计划
      </Link>

      <p className="text-sm font-medium text-accent">阅读训练</p>
      <h1 className="mt-1.5 text-[24px] leading-tight font-semibold tracking-tight text-content">
        这条阅读训练当前不可用
      </h1>
      <p className="mt-2.5 text-[13.5px] leading-relaxed text-content-soft">
        这条任务暂时没有可用的真题。请先检查试卷和用途，再回到「今日」重新生成计划。
      </p>

      <Notice tone="warn" className="mt-5" title="具体原因">
        {reason}
      </Notice>

      <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-edge pt-4">
        <Link
          href="/practice/papers"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-sm border border-accent bg-surface-raised px-3.5 text-[13px] font-medium text-accent transition-colors hover:bg-accent hover:text-surface-raised"
        >
          <BookOpenCheck className="size-4" />
          查看真题库
        </Link>
        <Link
          href="/today"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-sm border border-edge-strong px-3.5 text-[13px] font-medium text-content transition-colors hover:border-content-faint"
        >
          返回今日计划
          <ArrowRight className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}
