import Link from "@/components/ui/study-link";
import { Activity, ArrowRight, CalendarCheck, CheckCheck, Clock3, type LucideIcon } from "lucide-react";
import { PaperTip, RecallProgress } from "@/components/learning-brief";
import { StudyCycleSummary } from "@/components/study-cycle-summary";
import { StudyTrack } from "@/components/study-track";
import { Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/states";
import { needsHumanReview } from "@/domain/profile-evidence";
import { MASTERY_LABELS, SKILLS, SKILL_LABELS } from "@/domain/types";
import { addDays, formatISODate } from "@/lib/date";
import { cn } from "@/lib/utils";
import { getRecallSummary } from "@/services/drill-reminders";
import { learningActivity, summarizeActivity } from "@/services/learning-activity";
import { getPaperGuidance } from "@/services/paper-practice";
import { getStudyCycleView } from "@/services/study-cycle";
import { ActivityHeat } from "./activity-heat";
import type { ProgressView } from "./progress-view";

export function Overview({ repos, profileId, today, recentFrom, skillProfile }: ProgressView) {
  const cycle = getStudyCycleView(repos, profileId, today);
  const recall = getRecallSummary(repos, profileId, today);
  const tip = getPaperGuidance(repos, profileId, today);
  const activity = learningActivity(repos, profileId, today);
  const totals = summarizeActivity(activity);

  const skills = skillProfile?.basedOnDiagnosticId
    ? SKILLS.flatMap((skill) => {
        const state = skillProfile.skills[skill];
        return state ? [{ skill, state }] : [];
      })
    : [];

  return (
    <>
      <div className="grid min-w-0 gap-4 sm:gap-5 lg:grid-cols-2">
        <Panel aria-label="近 28 天训练统计" className="progress-overview">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold">近 28 天训练概览</h2>
            <span className="tabular text-xs text-content-soft">{addDays(today, -27)} 至 {today}</span>
          </div>
          <dl className="progress-stats">
            <HeaderStat icon={Clock3} label="累计记录时长" value={totals.minutes} unit="分钟" />
            <HeaderStat icon={CalendarCheck} label="训练天数" value={totals.active} unit="天" />
            <HeaderStat icon={CheckCheck} label="完成任务" value={totals.tasks} unit="项" />
            <HeaderStat icon={Activity} label="训练记录" value={totals.sessions} unit="次" />
          </dl>
          <div className="progress-next">
            <p>{totals.sessions ? "用新卷检验独立作答表现。" : "完成训练后自动更新。"}</p>
            {cycle ? (
              <Link href="/progress?tab=records" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent hover:underline">
                查看训练记录 <ArrowRight size={16} aria-hidden />
              </Link>
            ) : <StudyCycleSummary cycle={null} />}
          </div>
        </Panel>
        <Panel aria-labelledby="activity-heading" className="min-w-0">
          <ActivityHeat activity={activity} />
        </Panel>
      </div>

      {cycle && <StudyCycleSummary cycle={cycle} />}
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
              description="完成诊断后可查看各科起点。已完成的阅读可在「训练记录」查看。"
              action={
                <Link href="/diagnostic" className="rounded-sm bg-accent px-3 py-2 text-[13px] font-medium text-surface-raised hover:bg-accent-hover">
                  去做诊断
                </Link>
              }
            />
          </div>
        ) : (
          <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-content-soft">
            依据站内诊断和日常练习，不含自报整卷。阅读包含词汇练习。百分制参考值不能换算为六级成绩。
          </p>
        )}
        {skills.length > 0 && <ul className="skill-list mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {skills.map(({ skill, state: s }) => {
            // 两种"无结论"状态都不显示分数：
            // unassessed = 没有测量工具；insufficient_evidence = 证据不够。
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
                    <StudyTrack track={skill} className="skill-symbol" /> {SKILL_LABELS[skill]}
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
                      <span className="text-xs font-normal text-content-soft">参考值 </span>{s.score} <span className="text-xs font-normal text-content-soft">/ 100</span>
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
    </>
  );
}

function HeaderStat({ icon: Icon, label, value, unit }: {
  icon: LucideIcon;
  label: string;
  value: number;
  unit: string;
}) {
  const hours = unit === "分钟" ? Math.floor(value / 60) : 0;
  const remainder = hours ? value % 60 : value;
  return (
    <div className="progress-stat">
      <dt><Icon size={16} aria-hidden />{label}</dt>
      <dd className="tabular">
        {hours > 0 && <><strong>{hours}</strong> 小时</>}
        {(!hours || remainder > 0) && <><strong>{remainder}</strong> {unit}</>}
      </dd>
    </div>
  );
}
