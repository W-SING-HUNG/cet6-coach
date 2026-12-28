import { reviewOutlook } from "@/domain/review-outlook";
import { Outlook } from "./outlook";
import { CoachPick } from "@/components/coach-pick";
import { coachHome } from "@/services/coach";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, BookMarked, BookOpenCheck, CalendarClock, CheckCheck, type LucideIcon, RefreshCw, Repeat2, TimerReset } from "lucide-react";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { listReadingRetests } from "@/services/reading-retest";
import { formatDisplayDate, relativeDay, todayISO } from "@/lib/date";
import { PageHeader, Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/states";
import { SKILL_LABELS } from "@/domain/types";
import { getPlannedReadingReview } from "@/services/plan";
import { getReviewLibrary } from "@/services/drill-reminders";
import { nextVerificationDate, noteRestStatus } from "@/services/note-review";
import { NoteLibrary } from "./note-library";

export const metadata = { title: "复习" };
export const dynamic = "force-dynamic";

const primaryLink = "group inline-flex min-h-11 w-fit items-center gap-2 rounded-sm bg-accent px-4 text-sm font-medium text-surface-raised transition-colors hover:bg-accent-hover";

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ taskId?: string | string[] }>;
}) {
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const profileId = state.profile.id;
  const today = todayISO();
  const { taskId } = await searchParams;
  if (taskId !== undefined) {
    const review = typeof taskId === "string" ? getPlannedReadingReview(repos, profileId, taskId, today) : null;
    const nextItem = review?.pending[0];
    const unavailable = review ? review.total - review.answered - review.pending.length : 0;
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <PageHeader
          title="今日阅读复做"
          lead={nextItem ? "一题一题做。每次提交后，先看答案和下次复做日期，再继续。" : undefined}
        />
        {review && nextItem ? (
          <Panel className="next-review flex flex-col gap-4" aria-labelledby="next-review-heading">
            <div>
              <p className="tabular text-[13px] text-content-soft">
                今日安排 {review.total} 题 · 已做 {review.answered} 题 · 全组预计 {review.task.estimatedMinutes} 分钟
              </p>
              <progress className="my-3 block h-2 w-full overflow-hidden rounded-full accent-accent" max={review.total} value={review.answered} aria-label="今日复做进度" />
              {unavailable > 0 ? <p className="mt-1 text-[13px] text-content-soft">其中 {unavailable} 题暂时不可用，可以先做下面这道。</p> : null}
              <h2 id="next-review-heading" className="mt-4 text-lg font-semibold text-content">
                {nextItem.label}
              </h2>
            </div>
            <Link
              href={`/review/reading/${encodeURIComponent(nextItem.id)}?taskId=${encodeURIComponent(review.task.id)}`}
              prefetch={false}
              className={primaryLink}
            >
              {review.answered === 0 ? "开始今日复做" : "继续今日复做"}
              <ArrowRight aria-hidden="true" className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
            </Link>
          </Panel>
        ) : (
          <EmptyState
            title={review?.task.status === "completed" ? "今日阅读复做已完成" : "此复做安排当前不可用"}
            description={review?.task.status === "completed" ? "回到今日计划，看看接下来做什么。" : "回到今日计划查看最新任务。"}
            action={<Link href="/today" className={primaryLink}>回到今日计划 <ArrowRight aria-hidden="true" className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" /></Link>}
          />
        )}
        {nextItem ? <Link href="/today" className="inline-flex min-h-10 w-fit items-center text-sm font-medium text-accent hover:underline">回到今日计划</Link> : null}
      </div>
    );
  }

  const reading = listReadingRetests(repos, profileId, today);
  const notes = getReviewLibrary(repos, profileId, today).map(note => ({
    ...note, paperPractice: undefined, checkOn: nextVerificationDate(note),
  }));
  const exercises = repos.review.listAll(profileId);
  const mode = noteRestStatus(repos, profileId, today);
  const home = coachHome(repos, profileId, today, state.skillProfile);
  const schedule = reviewOutlook(today, { notes, reading, lessons: home.items, exercises });
  function exerciseList(items: typeof exercises) {
    return (
      <ul className={items.length > 1 ? "grid gap-2.5 lg:grid-cols-2" : undefined}>
        {items.map(item => (
          <li key={item.id} className="rounded-md border border-edge bg-surface-raised px-4 py-3">
            <p className="break-words text-sm leading-relaxed text-content">{item.prompt}</p>
            <p className="mt-1 text-[13px] text-content-soft">
              {item.contentRef?.contentType === "vocabulary_set" ? "词汇" : SKILL_LABELS[item.skill]} · {relativeDay(item.dueOn, today)}到期 · 已复习 {item.reps} 次
            </p>
          </li>
        ))}
      </ul>
    );
  }
  const hasReading = reading.due.length + reading.upcoming.length + reading.blocked.length + reading.completedCount > 0;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="复习队列" lead="按到期日查看复习内容，从「今日」开始练习。" />
      <div id={notes.length ? undefined : "notes"} className="scroll-mt-24">
        <Outlook key={today} schedule={schedule} mode={mode} />
      </div>
      {mode === "available" && <CoachPick home={home} source="review" />}
      {notes.length > 0 && <NoteLibrary notes={notes} today={today} mode={mode} />}
      {exercises.length > 0 ? (
        <section aria-labelledby="other-review-heading">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="other-review-heading" className="scroll-mt-24 text-base font-semibold text-content">专项复习</h2>
            {schedule.days[0].exercises > 0 && mode === "available" ? (
              <Link href="/today" className="text-sm font-medium text-accent hover:underline">
                从今日计划开始
              </Link>
            ) : null}
          </div>
          {exerciseList(exercises.slice(0, 4))}
          {exercises.length > 4 && (
            <details>
              <summary className="cursor-pointer py-3 text-sm font-medium text-accent">
                其余 {exercises.length - 4} 项
              </summary>
              {exerciseList(exercises.slice(4))}
            </details>
          )}
        </section>
      ) : null}
      {hasReading ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-6">
            <section aria-labelledby="reading-due-heading">
              <h2 id="reading-due-heading" className="scroll-mt-24 mb-3 flex items-center gap-2 text-lg font-semibold text-content">
                <TimerReset aria-hidden className="size-5 text-accent" />到期的阅读错题
              </h2>
              {reading.completedCount > 0 && <p className="mb-3 text-sm text-content-soft">已完成 {reading.completedCount} 道阅读错题的复做。</p>}
              {reading.due.length > 0 ? (
                <ul className="divide-y divide-edge rounded-lg border border-edge bg-surface-raised">
                  {reading.due.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 transition-colors hover:bg-surface">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium text-content">{item.label}</p>
                        <p className="mt-1 text-[13px] text-content-soft">
                          {relativeDay(item.dueOn, today)}到期
                          {item.reps > 0 ? ` · 已连续答对 ${item.reps} 次` : ""}
                        </p>
                      </div>
                      <Link
                        href={`/review/reading/${encodeURIComponent(item.id)}`}
                        prefetch={false}
                        aria-label={`复做 ${item.label}`}
                        className={primaryLink}
                      >
                        开始复做 <ArrowRight aria-hidden="true" className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  className="border-solid border-edge py-10"
                  icon={
                    <span aria-hidden className="relative grid size-16 place-items-center rounded-full bg-accent-soft text-accent">
                      <BookOpenCheck className="size-8" strokeWidth={1.7} />
                      <span className="absolute -top-1 right-0 size-3 rounded-full bg-amber-300" />
                    </span>
                  }
                  title="今天没有到期的阅读错题"
                  description={
                    reading.upcoming.length > 0
                      ? `下一题将在 ${formatDisplayDate(reading.upcoming[0].dueOn)} 到期。`
                      : reading.blocked.length ? "有部分题目暂停复做，详情见下方提示。"
                        : "在软件里做真题阅读时，答错的题目会在次日进入复做。"
                  }
                  action={
                    <Link
                      href="/today"
                      className={primaryLink}
                    >
                      回到今日计划 <ArrowRight aria-hidden="true" className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
                    </Link>
                  }
                />
              )}
            </section>

            {reading.upcoming.length > 0 ? (
              <section aria-labelledby="reading-upcoming-heading">
                <h2 id="reading-upcoming-heading" className="mb-3 text-base font-semibold text-content">
                  即将到期的阅读错题 <span className="text-[13px] font-normal text-content-soft">{reading.upcoming.length} 题</span>
                </h2>
                <ul className="divide-y divide-edge rounded-lg border border-edge bg-surface-raised">
                  {reading.upcoming.slice(0, 12).map((item) => (
                    <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                      <span className="min-w-0 break-words text-content">{item.label}</span>
                      <span className="text-[13px] text-content-soft">{formatDisplayDate(item.dueOn)}</span>
                    </li>
                  ))}
                  {reading.upcoming.length > 12 ? (
                    <li className="px-4 py-2.5 text-[13px] text-content-soft">还有 {reading.upcoming.length - 12} 题将在到期时显示。</li>
                  ) : null}
                </ul>
              </section>
            ) : null}

            {reading.blocked.length > 0 ? (
              <section aria-labelledby="blocked-reading-heading">
                <h2 id="blocked-reading-heading" className="mb-3 text-base font-semibold text-content">
                  暂时无法复做
                </h2>
                <ul className="divide-y divide-edge rounded-lg border border-edge bg-surface-raised">
                  {reading.blocked.map((item) => (
                    <li key={item.id} className="px-4 py-3">
                      <p className="break-words text-sm font-medium text-content">{item.label}</p>
                      <p className="mt-1 text-[13px] text-content-soft">{item.message}</p>
                    </li>
                  ))}
                </ul>
                <Link href="/practice/papers" className="mt-2 inline-flex min-h-10 items-center gap-2 text-sm font-medium text-accent hover:underline">检查试卷 <ArrowRight aria-hidden className="size-4" /></Link>
              </section>
            ) : null}
          </div>
          <Panel as="article">
            <h2 className="flex items-center gap-2 font-semibold text-content">
              <Repeat2 aria-hidden className="size-5 text-accent" />阅读错题怎么复习？
            </h2>
            <ol className="mt-4 space-y-4">
              <ReviewStep icon={CalendarClock} title="次日再做一遍" note="先独立作答，提交后再对照原文找依据。" />
              <ReviewStep icon={RefreshCw} title="答对后隔 3 天再做" note="如果答错，连续答对次数归零，次日再练。" />
              <ReviewStep icon={CheckCheck} title="连续答对两次" note="这道题移出到期队列。换一篇新真题验证同样的方法。" />
            </ol>
            <Link href="/practice" className="group mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-sm bg-accent-soft text-sm font-medium text-accent transition-colors hover:bg-accent/15">
              去练习 <ArrowRight aria-hidden className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
            </Link>
          </Panel>
        </div>
      ) : (
        <Panel className="review-guide">
          <div className="-my-2 flex flex-wrap items-center justify-between gap-x-2">
            <h2 className="font-semibold">哪些练习会进入复习？</h2>
            <Link href="/today" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent hover:underline">
              回到今日计划 <ArrowRight aria-hidden size={16} />
            </Link>
          </div>
          <ul className="mt-4 grid gap-x-8 gap-y-4 border-t border-edge pt-4 md:grid-cols-2">
            <ReviewStep icon={CalendarClock} title="重点笔记" note="从强化练习中选入，按时完成时在第 1、3、7 天核对。" />
            <ReviewStep icon={RefreshCw} title="短课复练" note="完成两道例题后，按答题情况安排下一轮。" />
            <ReviewStep icon={CheckCheck} title="阅读错题" note="在线真题答错后次日复做，连续答对两次后移出队列。" />
            <ReviewStep icon={BookMarked} title="词汇错题" note="答错后次日再练。独立拼对原词，复习间隔逐步延长。" />
          </ul>
        </Panel>
      )}
    </div>
  );
}

function ReviewStep({ icon: Icon, title, note }: { icon: LucideIcon; title: string; note: string }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
        <Icon className="size-4" aria-hidden />
      </span>
      <div>
        <p className="text-sm font-semibold text-content">{title}</p>
        <p className="mt-1 text-[13px] leading-relaxed text-content-soft">{note}</p>
      </div>
    </li>
  );
}
