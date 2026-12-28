import Link from "next/link";
import { ArrowRight, History } from "lucide-react";
import { EmptyState } from "@/components/ui/states";
import { Panel } from "@/components/ui/panel";
import { mockLimitations, pendingReviews } from "@/domain/full-mock";
import { formatDisplayDate, formatISODate } from "@/lib/date";
import { coachHome } from "@/services/coach";
import type { ProgressView } from "./progress-view";
import { ReadingHistory } from "./reading-history";

export function TrainingRecords({ repos, profileId, today, recentFrom, skillProfile }: ProgressView) {
  const term = repos.studyCycles.listMaintenanceLogs(profileId).filter(log => log.kind !== "rest" && log.date <= today);
  const papers = [...repos.studyCycles.listMocks(profileId), ...term.flatMap(row => row.mock ? [row.mock] : [])]
    .filter(row => row.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const coach = coachHome(repos, profileId, today, skillProfile);
  const readingHistory = repos.expert.listCompletedReadingRuns(profileId, 10);
  const sessions = repos.records.listRecentSessions(profileId, 60);
  const vocabulary = sessions.filter(session => session.kind === "vocabulary_recall" && session.taskId).slice(0, 6);
  const activityOnly = ([
    ["writing_drill", "写作练习"], ["translation_drill", "翻译练习"], ["review", "复习记录"],
  ] as const).flatMap(([kind, label]) => {
    const records = sessions.filter((session) => session.kind === kind);
    return records.length
      ? [{ label, count: records.length, minutes: records.reduce((sum, item) => sum + item.durationMinutes, 0) }]
      : [];
  });
  const notes = sessions
    .filter((session) => session.kind === "guided_drill" && session.taskId)
    .slice(0, 8);

  if (!term.length && !papers.length && !readingHistory.length && !coach.answered && !sessions.length) {
    const resume = coach.pick?.phase === "open" ? coach.pick : null;
    return (
      <EmptyState className="coach-panel sm:py-14" icon={<History aria-hidden />}
        title={resume ? "你还有一节短课没练完" : "还没有训练记录"}
        description={resume ? "答完第二题，这节课的结果就会出现在这里。" : "完成训练后，可以回看练习用时、答题结果和复盘笔记。短课和真题分别记录。"}
        action={
          <Link href={resume ? `/practice/coach/${resume.id}` : "/today"}
            className="coach-button inline-flex min-h-11 items-center gap-2 rounded-sm bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover">
            {resume ? "继续上次短课" : "查看今日计划"} <ArrowRight aria-hidden size={16} />
          </Link>
        }
      />
    );
  }

  return (
    <>
      {term.length ? (
        <Panel aria-label="开学训练记录">
          <h2 className="text-base font-semibold text-content">开学训练记录</h2>
          <p className="mt-1 text-[13px] text-content-soft">累计 {term.length} 次，共 {term.reduce((sum, row) => sum + row.minutes, 0)} 分钟。近 28 天的记录已计入训练概览。</p>
          <ul className="mt-2 divide-y divide-edge">
            {term.slice(-5).reverse().map(row => (
              <li key={row.date} className="py-2 text-sm leading-relaxed [overflow-wrap:anywhere]">
                <p className="font-medium text-content">{formatDisplayDate(row.date)} · {row.title} · {row.minutes} 分钟</p>
                <p className="text-content-soft">{row.note}</p>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      {papers.length > 0 && (
        <Panel aria-label="最近的整卷记录">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-content">最近整卷 · 自报</h2>
            <Link href="/plan/mocks" className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">查看验收依据</Link>
          </div>
          <ol className="mt-2 divide-y divide-edge">
            {papers.slice(-2).reverse().map(row => {
              const limits = mockLimitations(row, papers);
              const pending = pendingReviews(row);
              const output = row.reviewFailed ? "写译有未通过项" : pending.length ? pending.join("、") + "待复核" : "写译复核通过";
              return (
                <li key={row.cycleId + row.date} className="py-2 text-sm leading-relaxed">
                  <p className="tabular font-medium text-content [overflow-wrap:anywhere]">{row.date} · {row.paper}</p>
                  <p className="tabular text-content-soft">听力 {row.listening}/25 · 阅读 {row.reading}/30 · {output}</p>
                  {limits.length > 0 ? <p className="text-warn">仅供复盘。{limits.join("，")}。</p> :
                    row.date < recentFrom ? <p className="text-content-soft">超过 14 天，留作历史对照。</p> : null}
                </li>
              );
            })}
          </ol>
          <p className="mt-1 text-[13px] leading-relaxed text-content-soft">按登记日期展示，可能来自不同阶段。能否减量还要核对日期间隔、验收阶段和复习情况。</p>
        </Panel>
      )}
      {coach.answered ? (
        <section aria-label="短课进度" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-edge bg-surface-raised p-5">
          <div>
            <h2 className="text-base font-semibold text-content">短课进度</h2>
            <p className="tabular mt-2 text-sm text-content">累计答对 {coach.correct} / {coach.answered} 题 · 通过两轮复练 {coach.passed} / {coach.items.length} 课</p>
            <p className="mt-1 text-[13px] text-content-soft">复练两题交完再计分。含重复练习，跳过或直接看讲解不计答对。短课单独统计，不计入真题成绩或计划时长。</p>
          </div>
          <Link href="/practice/coach" className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">
            {coach.dueCount ? `复练 ${coach.dueCount} 课` : "查看短课"}
          </Link>
        </section>
      ) : null}
      {vocabulary.length > 0 && (
        <section aria-label="词汇练习记录" className="coach-panel rounded-lg border border-edge bg-surface-raised px-4 py-4 sm:px-6 sm:py-5">
          <h2 className="text-base font-semibold text-content">词汇练习记录</h2>
          <ul className="mt-2 divide-y divide-edge">
            {vocabulary.map(item => <li key={item.id}>
              <Link href={`/practice/${item.taskId}`} prefetch={false}
                className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 text-sm text-content-soft hover:text-accent">
                <span>{formatDisplayDate(formatISODate(new Date(item.finishedAt)))} · {item.durationMinutes} 分钟</span>
                <span className="tabular font-medium text-accent">答对 {item.correctCount} / {item.totalCount} · 回看记录</span>
              </Link>
            </li>)}
          </ul>
        </section>
      )}
      {notes.length ? (
        <section aria-label="强化复盘笔记" className="coach-panel rounded-lg border border-edge bg-surface-raised px-4 py-4 sm:px-6 sm:py-5">
          <h2 className="text-base font-semibold text-content">强化复盘笔记</h2>
          <p className="mt-1 text-[13px] text-content-soft">先回忆上次的错因，再打开记录核对。用时与笔记由你自己填写。</p>
          <ul className="mt-2 divide-y divide-edge">
            {notes.map((item) => (
              <li key={item.id}>
                <Link className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 text-sm hover:underline"
                  href={`/practice/${item.taskId}`}>
                  <span className="text-content">{repos.plan.getTask(item.taskId!)?.title ?? "自备练习"}</span>
                  <span className="text-[13px] text-accent">{formatDisplayDate(formatISODate(new Date(item.finishedAt)))} · {item.durationMinutes} 分钟</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <ReadingHistory repos={repos} history={readingHistory} />
      {activityOnly.length ? (
        <section aria-label="写译与复习记录" className="coach-panel rounded-lg border border-edge bg-surface-raised px-4 py-4 sm:px-6 sm:py-5">
          <h2 className="text-base font-semibold text-content">写译与复习记录</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-content-soft">
            从最近 60 条日常记录中统计次数和用时。写译质量需另行复核，旧版关键词匹配分不参与能力估计。复习勾选只表示核对过。
          </p>
          <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
            {activityOnly.map((entry) => (
              <div key={entry.label}>
                <dt className="text-content-soft">{entry.label}</dt>
                <dd className="tabular mt-1 text-content">{entry.count} 次 · {entry.minutes} 分钟</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </>
  );
}
