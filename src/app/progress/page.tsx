import { ProgressTabs } from "./progress-tabs";
import { learningActivity } from "@/services/learning-activity";
import { PaperTip, RecallProgress } from "@/components/learning-brief";
import { getRecallSummary } from "@/services/drill-reminders";
import { getPaperGuidance } from "@/services/paper-practice";
import { coachHome } from "@/services/coach";
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  Activity, BookOpen, CalendarCheck, CheckCheck, Clock3, Headphones, Info, Languages, PenLine,
  type LucideIcon,
} from "lucide-react";
import { PageHeader, Panel } from "@/components/ui/panel";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getDiagnosticOutcome } from "@/services/diagnostic";
import { MOCK_STANDARD, mockLimitations, pendingReviews } from "@/domain/full-mock";
import { getStudyCycleView } from "@/services/study-cycle";
import { StudyCycleSummary } from "@/components/study-cycle-summary";
import { addDays, formatDisplayDate, formatISODate, todayISO } from "@/lib/date";
import { EmptyState } from "@/components/ui/states";
import { ActivityHeat } from "./activity-heat";
import { ReadingHistory } from "./reading-history";
import {
  DIMENSION_LABELS,
  MASTERY_LABELS,
  SKILLS,
  SKILL_LABELS,
  type DiagnosticDimension,
} from "@/domain/types";
import { cn } from "@/lib/utils";
import { needsHumanReview, objectiveTags, practiceTagLabel } from "@/domain/profile-evidence";
import { objectiveSummary } from "@/domain/scoring";

export const metadata = { title: "进度" };
export const dynamic = "force-dynamic";

// 训练量和能力证据分别呈现，无法判断的模块不显示估算分数。
const skillIcons = { listening: Headphones, reading: BookOpen, writing: PenLine, translation: Languages };

export default async function ProgressPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const selected = tab === "records" || tab === "analysis" ? tab : "summary";
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const profileId = state.profile.id;
  const today = todayISO();
  const skillProfile = state.skillProfile;
  const recall = getRecallSummary(repos, profileId, today);
  const tip = getPaperGuidance(repos, profileId, today);
  const term = repos.studyCycles.listMaintenanceLogs(profileId).filter(log => log.kind !== "rest" && log.date <= today);
  const papers = [...repos.studyCycles.listMocks(profileId), ...term.flatMap(row => row.mock ? [row.mock] : [])]
    .filter(row => row.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const recentFrom = addDays(today, 1 - MOCK_STANDARD.windowDays);
  const coach = coachHome(repos, profileId, today, skillProfile);
  const outcome = getDiagnosticOutcome(repos, profileId);
  const activity = learningActivity(repos, profileId, today);
  const readingHistory = repos.expert.listCompletedReadingRuns(profileId, 10);
  const attempts = repos.records.listRecentAttempts(profileId, 60);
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

  const totalMinutes = activity.reduce((sum, a) => sum + a.minutes, 0);
  const activeDays = activity.filter((a) => a.sessions > 0).length;
  const totalTasks = activity.reduce((sum, a) => sum + a.tasksCompleted, 0);
  const totalSessions = activity.reduce((sum, a) => sum + a.sessions, 0);

  const errorCounts = new Map<string, number>();
  for (const attempt of attempts) {
    for (const tag of objectiveTags(attempt)) {
      errorCounts.set(tag, (errorCounts.get(tag) ?? 0) + 1);
    }
  }
  const topErrors = [...errorCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

  // 初诊线索按当前规则重算。长期保存的旧自动标签不能当作现在的弱点。
  const checks = [
    ...(skillProfile?.weaknesses.filter((item) => item.source === "manual") ?? []),
    ...(outcome?.weaknesses ?? []),
  ];
  const skills = skillProfile?.basedOnDiagnosticId
    ? SKILLS.flatMap((skill) => {
        const state = skillProfile.skills[skill];
        return state ? [{ skill, state }] : [];
      })
    : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="进度" aside={<ProgressTabs selected={selected} />} />
      {selected === "summary" && <>
        <div className="grid min-w-0 gap-5 lg:grid-cols-2">
          <Panel aria-label="近 28 天训练统计" className="grid min-w-0 gap-4 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold">训练概览</h2>
              <span className="tabular text-xs text-content-soft">{addDays(today, -27)} 至 {today}</span>
            </div>
            <dl className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <HeaderStat icon={Clock3} label="记录时长" value={totalMinutes} unit="分钟" />
              <HeaderStat icon={CalendarCheck} label="有训练的天数" value={activeDays} unit="天" />
              <HeaderStat icon={CheckCheck} label="完成计划任务" value={totalTasks} unit="个" />
              <HeaderStat icon={Activity} label="训练记录" value={totalSessions} unit="次" />
            </dl>
            <p className="text-[13px] leading-relaxed text-content-soft">训练时长反映投入。想核对学习效果，请查看独立完成的新卷记录。</p>
          </Panel>
          <Panel aria-labelledby="activity-heading" className="min-w-0 sm:p-6">
            <ActivityHeat activity={activity} />
            <p className="mt-1 text-xs leading-relaxed text-content-soft">点选日期查看明细。记录时间越长，颜色越深。</p>
          </Panel>
        </div>

        <StudyCycleSummary cycle={getStudyCycleView(repos, profileId, today)} />
        <RecallProgress summary={recall} />
        {tip ? <PaperTip tip={tip} /> : null}
        <section aria-labelledby="skills-heading">
          <h2 id="skills-heading" className="text-base font-semibold tracking-tight text-content">
            四个计分模块的能力估计 · 站内练习
          </h2>
          {skills.length === 0 ? (
            <div className="mt-3">
              <EmptyState
                title="还没有能力画像"
                description="完成诊断后可在这里查看起点。已经完成的阅读在下方单独记录。"
                action={
                  <Link href="/diagnostic" className="rounded-sm bg-accent px-3 py-2 text-[13px] font-medium text-surface-raised hover:bg-accent-hover">
                    去做诊断
                  </Link>
                }
              />
            </div>
          ) : (
            <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-content-soft">
              参考值来自站内诊断和日常练习，不含自报整卷。阅读估计包含词汇练习。真题表现请查看整卷记录。
            </p>
          )}
          {skills.length > 0 && <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {skills.map(({ skill, state: s }) => {
              // 两种"无结论"状态都不显示分数：
              // unassessed = 没有测量工具；insufficient_evidence = 证据不够。
              const Icon = skillIcons[skill];
              const noConclusion = s.status !== "assessed";
              const date = formatISODate(new Date(s.lastUpdatedAt));
              const historical = date < recentFrom;
              const badge =
                s.status === "unassessed"
                  ? "尚未有效评估"
                  : s.status === "insufficient_evidence"
                    ? "证据不足"
                    : null;
              return (
                <li
                  key={skill}
                  className={cn(
                    "rounded-md border bg-surface-raised p-4",
                    noConclusion ? "border-edge" : "border-accent/25",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-2 text-[15px] font-semibold text-content">
                      <Icon aria-hidden className="size-4 text-accent" /> {SKILL_LABELS[skill]}
                    </p>
                    {badge ? (
                      <span
                        data-testid={`progress-${s.status}-${skill}`}
                        className="shrink-0 rounded-full bg-surface px-2.5 py-1 text-xs text-content-soft"
                      >
                        {badge}
                      </span>
                    ) : (
                      <p className="tabular text-[22px] leading-none font-semibold text-accent">
                        <span className="text-xs font-normal text-content-soft">参考值 </span>{s.score}
                      </p>
                    )}
                  </div>
                  {noConclusion ? (
                    <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
                      {needsHumanReview(skill)
                        ? skill === "writing" ? "请复核作文的切题程度、论证和表达。" : "请对照原文复核遗漏、误译和语法。"
                        : s.status === "unassessed"
                          ? skill === "listening"
                            ? "听力需要配套录音。请用未听过的真题独立作答，核对听力表现。"
                            : (s.unassessedReason ?? "该模块当前缺少有效测量手段。")
                          : "可用作答还太少，请先做一组新题。"}
                    </p>
                  ) : (
                    <p className="mt-2 text-[13px] text-content-soft">
                      {historical ? "历史样本" : s.confidence === "low" || s.evidenceCount < 5 ? "方向性估计" : MASTERY_LABELS[s.mastery]}
                      {" · "}{s.evidenceCount} 条记录 · {date}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>}
        </section>
      </>}
      {selected === "records" && <>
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
              <Link href="/plan/mocks" className="text-sm font-medium text-accent hover:underline">查看验收依据</Link>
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
          <section aria-label="词汇练习记录" className="rounded-md border border-edge bg-surface-raised px-5 py-4">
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
          <section aria-label="强化复盘笔记" className="rounded-md border border-edge bg-surface-raised px-5 py-4">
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
          <section aria-label="写译与复习记录" className="rounded-md border border-edge bg-surface-raised px-5 py-4">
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

      </>}
      {selected === "analysis" &&
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-6">
            {outcome ? (
              <section aria-labelledby="dimensions-heading">
                <h2
                  id="dimensions-heading"
                  className="text-base font-semibold tracking-tight text-content"
                >
                  五个维度的诊断明细
                </h2>
                <div className="mt-3 overflow-hidden rounded-md border border-edge bg-surface-raised">
                  {outcome.dimensionResults.map((result) => {
                    const observed = objectiveSummary(result);
                    const label = DIMENSION_LABELS[result.dimension];
                    const detail = needsHumanReview(result.dimension)
                      ? result.gradedItems ? `${label}已交 ${result.gradedItems} 份样本，需另行复核` : `${label}没有可复核的作答`
                      : observed?.text ?? `${label}尚未有效评估`;
                    return (
                      <div key={result.dimension}
                        className="flex flex-wrap items-center justify-between gap-2 border-b border-edge px-4 py-2.5 text-[13px] last:border-0">
                        <span className="tabular text-content">{detail}</span>
                        {observed && (result.status !== "assessed" || result.confidence === "low") ? (
                          <span className="text-[12px] text-content-soft">样本较少</span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <p className="mt-2 max-w-2xl text-[12px] leading-relaxed text-content-faint">
                  按原诊断作答重新核对，未答题不计入答对比例。
                  <Link href="/diagnostic/result" className="inline-flex py-2 text-accent hover:underline">查看诊断依据和建议</Link>
                </p>
              </section>
            ) : null}

            <section aria-labelledby="errors-heading">
              <h2 id="errors-heading" className="text-base font-semibold tracking-tight text-content">
                日常练习中的错题标签
              </h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-content-soft">
                统计最近 60 条作答中的客观错题。同一组题可能出现多次，标签只提示题型，具体错因请回看原题核实。
              </p>
              {topErrors.length === 0 ? (
                <p className="mt-3 rounded-md border border-edge bg-surface-raised px-4 py-3.5 text-[13px] leading-relaxed text-content-soft">
                  做过日常练习后，可以在这里查看题目附带的错题标签。
                </p>
              ) : (
                /*
                  用「标签 + 计数」的紧凑列表，而不是条形图。
                  理由：读者需要的判断是"哪个错因占比最大"，
                  这由排序 + 计数就能回答；为 8 个标签画 8 条等宽小条并不帮助判断。
                */
                <ul className="mt-3 divide-y divide-edge overflow-hidden rounded-md border border-edge bg-surface-raised">
                  {topErrors.map(([tag, count], i) => (
                    <li key={tag} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="tabular w-6 shrink-0 font-mono text-[12px] text-content-faint">
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13px] text-content-soft">
                        {practiceTagLabel(tag)}
                      </span>
                      <span className="tabular shrink-0 text-[13px] font-medium text-content">{count}</span>
                      <span className="shrink-0 text-[11.5px] text-content-faint">次</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <aside className="flex min-w-0 flex-col gap-6">
            {checks.length > 0 ? (
              <section aria-labelledby="weaknesses-heading">
                <h2
                  id="weaknesses-heading"
                  className="text-base font-semibold tracking-tight text-content"
                >
                  复查线索与个人备注
                </h2>
                <ul className="mt-3 flex flex-col gap-2.5">
                  {checks.map((weakness) => (
                    <li
                      key={weakness.source + weakness.id}
                      className="rounded-md border border-edge bg-surface-raised px-3.5 py-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[13.5px] font-medium text-content">{weakness.label}</p>
                        <span className="rounded-sm border border-edge-strong px-1.5 py-px font-mono text-[10px] text-content-faint">
                          {weakness.source === "diagnostic" ? "初始诊断" : "手动"}
                        </span>
                      </div>
                      <p className="mt-1.5 text-[13px] leading-relaxed text-content-soft">
                        {weakness.detail}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="rounded-md bg-accent-soft px-4 py-4">
              <p className="flex items-start gap-2 text-[13px] leading-relaxed text-content-soft">
                <Info className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                <span>
                  这里展示的是诊断与练习结果。正式成绩以考试结果为准。
                </span>
              </p>
            </section>
          </aside>
        </div>
      }
    </div>
  );
}

function HeaderStat({ icon: Icon, label, value, unit }: {
  icon: LucideIcon;
  label: string;
  value: number;
  unit: string;
}) {
  return (
    <div className="progress-stat flex min-w-0 flex-col justify-center rounded-md p-3 sm:p-5">
      <dt className="flex items-center gap-1.5 text-[13px] font-medium text-content-soft">
        <Icon className="size-4 shrink-0 text-accent" aria-hidden />{label}
      </dt>
      <dd className="mt-2 flex flex-wrap items-baseline gap-1.5">
        <span className="tabular text-2xl leading-none font-semibold text-content sm:text-[30px]">{value}</span>
        <span className="text-[13px] text-content-soft">{unit}</span>
      </dd>
    </div>
  );
}

export type { DiagnosticDimension };
