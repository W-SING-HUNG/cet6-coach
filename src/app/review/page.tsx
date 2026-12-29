import { getReviewQueue } from "@/services/review-queue";
import { Outlook } from "./outlook";
import { TRACK_LABELS } from "@/domain/coach";
import { ReviewList } from "./review-list";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, BookMarked, BookOpenCheck, CalendarClock, CheckCheck, type LucideIcon, RefreshCw, TimerReset } from "lucide-react";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { formatDisplayDate, relativeDay, todayISO } from "@/lib/date";
import { PageHeader, Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/states";
import { getPlannedReadingReview } from "@/services/plan";
import { NoteLibrary } from "./note-library";

export const metadata = { title: "复习" };
export const dynamic = "force-dynamic";

const primaryLink = "group inline-flex min-h-11 w-fit items-center gap-2 rounded-sm bg-accent px-4 text-sm font-medium text-surface-raised transition-colors hover:bg-accent-hover";

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ taskId?: string | string[]; note?: string | string[] }>;
}) {
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const profileId = state.profile.id;
  const today = todayISO();
  const { taskId, note: selectedNote } = await searchParams;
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

  const {
    mode, notes, reading, exercises, lessons, schedule, deck, assigned, planned,
    recall, reminders, readyLessons, others, previews,
  } = getReviewQueue(repos, profileId, today);
  const hasReading = reading.due.length + reading.upcoming.length + reading.blocked.length + reading.completedCount > 0;
  const hasHistory = hasReading || notes.length + exercises.length + lessons.length > 0;
  const noteId = notes.find(item => item.id === selectedNote)?.id;
  const dueCount = schedule.days[0].exercises;
  const exerciseRows = exercises.map(item => ({
    id: item.id, label: item.prompt,
    detail: [item.category, relativeDay(item.dueOn, today) + "到期",
      `已复习 ${item.reps} 次`, assigned.has(item.id) && "今日计划"].filter(Boolean).join(" · "),
  }));
  const scheduled = exerciseRows.slice(0, dueCount);
  const upcoming = exerciseRows.slice(dueCount);
  const guide = (
    <ul className="mt-3 grid gap-x-8 gap-y-4 border-t border-edge pt-4 md:grid-cols-2">
      <ReviewStep icon={CalendarClock} title="重点笔记" note="强化练习中选入的笔记，按时完成时在第 1、3、7 天核对。" />
      <ReviewStep icon={RefreshCw} title="短课复练" note="两道例题都做完后，按作答情况安排下一轮。" />
      <ReviewStep icon={CheckCheck} title="阅读错题" note="在线真题答错后次日复做，连续答对两次后移出队列。" />
      <ReviewStep icon={BookMarked} title="词汇错题" note="答错后次日再练。独立拼对原词，复习间隔逐步延长。" />
    </ul>
  );

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <PageHeader title="复习队列" lead={hasHistory ? "切换类别查看今天的内容，点日期预览接下来的一周。" : "练习后，在这里查看接下来一周的复习安排。"} />
      <Outlook key={today} schedule={schedule} mode={mode} previews={previews} panels={{
        notes: notes.length ? (
          <NoteLibrary key={noteId} notes={notes} today={today} mode={mode} initialId={noteId}
            action={recall && reminders.length ? (
              <StartLink href={`/practice/${encodeURIComponent(recall.id)}`} text={`今日回忆 · ${reminders.length} 条`} />
            ) : null} />
        ) : null,
        reading: hasReading ? (
          <Panel aria-labelledby="reading-due-heading">
            <QueueHeader id="reading-due-heading" icon={TimerReset} title="到期的阅读错题"
              hint={reading.completedCount ? `已完成 ${reading.completedCount} 道错题的复做。` : "先独立作答，再回原文找依据。"}
              action={planned?.pending.length ? (
                <StartLink href={`/review?taskId=${encodeURIComponent(planned.task.id)}`}
                  text={`${planned.answered ? "继续" : "开始"}今日复做 · ${planned.pending.length} 题`} />
              ) : null} />
            {reading.due.length ? <ReviewList label="到期阅读题" rows={reading.due.map(item => ({
              id: item.id,
              label: item.label,
              detail: [relativeDay(item.dueOn, today) + "到期", item.reps > 0 && `已连续答对 ${item.reps} 次`,
                planned?.pending.some(row => row.id === item.id) && "今日计划"].filter(Boolean).join(" · "),
              action: mode === "locked" ? undefined : {
                href: `/review/reading/${encodeURIComponent(item.id)}`,
                name: `复做 ${item.label}`, text: mode === "rest" ? "自愿复做" : "复做",
              },
            }))} /> : <p className="text-sm text-content-soft">今天没有到期的阅读错题。</p>}
            {reading.upcoming.length > 0 && (
              <details className="mt-2">
                <summary className={summary}>即将到期 · {reading.upcoming.length} 题</summary>
                <ReviewList label="未到期阅读题" rows={reading.upcoming.map(item => ({
                  id: item.id, label: item.label, detail: formatDisplayDate(item.dueOn) + " 到期",
                }))} />
              </details>
            )}
            {reading.blocked.length > 0 && (
              <details className="mt-2">
                <summary className={summary}>暂时无法复做 · {reading.blocked.length} 题</summary>
                <ReviewList label="暂时无法复做" rows={reading.blocked.map(item => ({
                  id: item.id, label: item.label, detail: item.message,
                }))} />
                <Link href="/practice/papers" className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-accent hover:underline">检查试卷 <ArrowRight aria-hidden className="size-4" /></Link>
              </details>
            )}
            <details className="mt-2">
              <summary className={summary}>阅读错题怎么复习？</summary>
              <p className="pb-2 text-sm leading-relaxed text-content-soft">
                答错后次日再做。答对后隔 3 天复做，连续答对两次就移出队列。中途答错，从次日重新开始。
              </p>
            </details>
          </Panel>
        ) : null,
        exercises: exercises.length ? (
          <Panel aria-labelledby="other-review-heading">
            <QueueHeader id="other-review-heading" icon={BookMarked} title="专项复习"
              hint={mode !== "available" ? "今天休息，复习项会保留。" : deck && assigned.size
                ? `今天已排 ${assigned.size} / ${dueCount} 项 · 本组预计 ${deck.estimatedMinutes} 分钟`
                : dueCount ? "到期题目留在队列，按每天可用的时间分组安排。" : "今天没有到期的专项练习。"}
              action={deck && assigned.size ? (
                <StartLink href={`/practice/${encodeURIComponent(deck.id)}`} text={`${deck.status === "in_progress" ? "继续" : "开始"}本组复习 · ${assigned.size} 项`} />
              ) : mode === "available" && dueCount ?
                <Link href="/today" className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">查看今日计划</Link> : null} />
            {scheduled.length > 0 && <ReviewList label="专项复习清单" rows={scheduled} />}
            {upcoming.length > 0 && (
              <details className="mt-2" key={dueCount ? "due" : "upcoming"} open={!dueCount}>
                <summary className={summary}>即将到期 · {upcoming.length} 项</summary>
                <ReviewList label="未到期专项" rows={upcoming} />
              </details>
            )}
          </Panel>
        ) : null,
        lessons: lessons.length ? (
          <Panel aria-labelledby="lessons">
            <QueueHeader id="lessons" icon={BookOpenCheck} title="短课复练"
              hint={readyLessons.length ? "先独立回答，再用第二题验证方法。" : "暂无到期短课，未答完的练习会保留。"} />
            <ReviewList label="短课清单" rows={[...readyLessons, ...others].map(item => ({
              id: item.id, label: item.title,
              detail: TRACK_LABELS[item.track] + " · " + (item.phase === "open" ? "第一题已答 · 未计入到期数"
                : relativeDay(item.state!.dueOn!, today) + "到期"),
              action: mode !== "available" || item.phase === "waiting" ? undefined : {
                href: `/practice/coach/${encodeURIComponent(item.id)}`,
                name: (item.phase === "open" ? "继续 " : "复练 ") + item.title, text: item.phase === "open" ? "继续" : "复练",
              },
            }))} />
          </Panel>
        ) : null,
      }} />
      {hasHistory ? (
        <details>
          <summary className={summary}>哪些练习会进入复习？</summary>
          {guide}
        </details>
      ) : (
        <Panel className="review-guide">
          <div className="-my-2 flex flex-wrap items-center justify-between gap-x-2">
            <h2 className="font-semibold">哪些练习会进入复习？</h2>
            <Link href="/today" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent hover:underline">
              回到今日计划 <ArrowRight aria-hidden size={16} />
            </Link>
          </div>
          {guide}
        </Panel>
      )}
    </div>
  );
}

const summary = "w-fit cursor-pointer py-3 text-sm font-medium text-accent hover:underline";

function StartLink({ href, text }: { href: string; text: string }) {
  return <Link className={primaryLink} prefetch={false} href={href}>{text}<ArrowRight aria-hidden size={16} /></Link>;
}

function QueueHeader({ id, icon: Icon, title, hint, action }: {
  id: string; icon: LucideIcon; title: string; hint: string; action?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 id={id} className="flex scroll-mt-24 items-center gap-2 text-lg font-semibold text-content">
          <Icon aria-hidden className="size-5 text-accent" />{title}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-content-soft">{hint}</p>
      </div>
      {action}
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
