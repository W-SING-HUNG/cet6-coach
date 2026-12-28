import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, CalendarDays, Check, ChevronDown, RotateCcw } from "lucide-react";
import { StudyTrack } from "@/components/study-track";
import { ProgressFill } from "@/components/ui/progress-fill";
import { SubmittedDraft } from "@/components/exercise/answer-draft";
import { answerDraftSlot, getRepositories } from "@/lib/study-request";
import { getDiagnosticOutcome, type DiagnosticOutcome } from "@/services/diagnostic";
import { getOnboardingState } from "@/services/onboarding";
import { Panel, PageHeader } from "@/components/ui/panel";
import { Notice } from "@/components/ui/states";
import { DIMENSION_LABELS, DIMENSION_EVIDENCE_REQUIREMENTS, SKILL_LABELS, SKILL_WEIGHTS } from "@/domain/types";
import { DIAGNOSTIC_RECHECK_PERCENT } from "@/domain/scoring";
import type { DimensionResult } from "@/domain/models";
import { cn } from "@/lib/utils";

export const metadata = { title: "诊断结果" };
// 结论来自数据库中的作答，必须请求时渲染
export const dynamic = "force-dynamic";

const DIMENSIONS = ["vocabulary", "reading", "writing", "translation", "listening"] as const;

export default async function DiagnosticResultPage() {
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const outcome = getDiagnosticOutcome(repos, state.profile.id);
  if (!outcome) redirect("/diagnostic");

  const { abilityEvidence, review, weaknesses, recommendations, unassessedNotices, partial } = outcome;
  const total = recommendations.reduce((sum, rec) => sum + rec.weight, 0);
  const weights = recommendations.map(rec => total ? rec.weight * 100 / total : 0);
  const shares = weights.map(Math.floor);
  const remainder = total ? 100 - shares.reduce((sum, value) => sum + value, 0) : 0;
  weights.map((value, i) => ({ i, fraction: value - shares[i] }))
    .sort((a, b) => b.fraction - a.fraction).slice(0, remainder).forEach(({ i }) => shares[i]++);

  return (
    <div>
      <SubmittedDraft slot={await answerDraftSlot(state.profile.id, "diagnostic")} />
      <PageHeader
        title="你的能力画像"
        lead={weaknesses.length
          ? <a href="#recheck" className="result-link">
              建议用新题复查{weaknesses.map(item => DIMENSION_LABELS[item.dimension]).join("、")}
              <ArrowRight className="size-4" aria-hidden />
            </a>
          : "先核对本次答案和原稿，再按今天的计划练习。"}
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Link prefetch={false} href="/today" className="group inline-flex min-h-11 items-center gap-2 rounded-sm bg-accent px-4 text-sm font-semibold text-surface-raised hover:bg-accent-hover">
              去看今天的计划 <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link prefetch={false} href="/plan" className="inline-flex min-h-11 items-center gap-2 rounded-sm px-3 text-sm font-medium text-accent hover:bg-accent-soft">
              <CalendarDays aria-hidden className="size-4" /> 阶段计划
            </Link>
          </div>
        }
      />
      {partial ? (
        <Notice tone="warn" className="mt-5" title="这是一次部分完成的诊断">
          有题目跳过、留空或没有有效选项，已从正确率中排除。音频缺失不计入漏答。
        </Notice>
      ) : null}

      <div className="mt-5 grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-6">
        <Panel aria-labelledby="abilities" className="divide-y divide-edge pb-0 sm:pb-0">
          <h2 id="abilities" className="pb-3 text-lg font-semibold text-content">五个能力维度</h2>
          {DIMENSIONS.map(dimension => {
            const result = abilityEvidence.find((row) => row.dimension === dimension);
            if (!result) return null;
            const responses = review.filter((row) => row.dimension === dimension);
            const notice = unassessedNotices.find((row) => row.dimension === dimension);
            return (
              <article key={dimension} className="result-row" data-testid={notice ? "unassessed-section" : undefined}>
                <div className="flex items-center gap-2.5">
                  <StudyTrack track={dimension} className="skill-symbol" />
                  <h3 className="font-semibold text-content">{DIMENSION_LABELS[dimension]}</h3>
                  <DimensionStatus result={result} answered={responses.length > 0} />
                </div>
                <div className="mt-2 sm:pl-[42px]">
                  {notice ? (
                    <div className="text-sm leading-relaxed text-content-soft">
                      <p>
                        <span className="font-medium text-content">
                          占卷面 {Math.round(SKILL_WEIGHTS[notice.dimension as keyof typeof SKILL_WEIGHTS] * 100)}%
                        </span>
                        {" · "}{notice.detail}
                      </p>
                      <p className="mt-1">{notice.nextStep}</p>
                    </div>
                  ) : (
                    <Evidence result={result} review={responses} />
                  )}
                </div>
              </article>
            );
          })}
        </Panel>

        <div className="grid min-w-0 gap-4">
          <Panel id="recheck" aria-labelledby="recheck-title" tabIndex={-1} className="scroll-mt-4 space-y-3">
            <h2 id="recheck-title" className="flex items-center gap-2 text-lg font-semibold text-content">
              <RotateCcw aria-hidden className="size-5 text-accent" /> 复查建议
            </h2>
            {weaknesses.length === 0 ? (
              <p className="text-sm leading-relaxed text-content-soft">
                这次没有足够依据指定优先复查的科目。先按常规计划练习，再用新题检查表现。
              </p>
            ) : weaknesses.map((weakness) => (
              <article key={weakness.id} className="border-t border-edge pt-3">
                <h3 className="flex flex-wrap items-baseline justify-between gap-x-2 font-semibold text-content">
                  {DIMENSION_LABELS[weakness.dimension]}
                  <span className="tabular text-[13px] font-medium text-content-soft">复查优先级 {weakness.severity}/3</span>
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-content-soft">{weakness.detail}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-content-faint">
                  相关练习 · {weakness.affectedSkills.map((skill) => SKILL_LABELS[skill]).join("、")}
                </p>
              </article>
            ))}
            <p className="border-t border-edge pt-3 text-[13px] leading-relaxed text-content-soft">
              只看本次初诊。词汇和阅读分别答满 3 题、正确率低于 {DIAGNOSTIC_RECHECK_PERCENT}% 的项目，建议换新题验证。
            </p>
          </Panel>
          <details className="rounded-lg border border-edge bg-surface-raised px-4 open:pb-4">
            <summary className="min-h-14 cursor-pointer py-4 font-semibold text-content hover:text-accent">初始练习时间分配</summary>
            <div>
              <p className="mb-4 text-sm leading-relaxed text-content-soft">
                这是初诊后的建议比例。每天的任务还会考虑可用时间和到期复习。
              </p>
              <div className="space-y-5">
                {recommendations.map((rec, index) => (
                  <div key={rec.skill}>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-content">{SKILL_LABELS[rec.skill]}</span>
                      <span className={cn(
                        "rounded-sm px-2 py-0.5 text-xs font-medium",
                        rec.priority === "core" ? "bg-accent-soft text-accent" : "bg-surface-sunken text-content-soft",
                      )}>
                        {rec.priority === "core" ? "核心" : "推荐"}
                      </span>
                      <span className="tabular ml-auto text-sm font-semibold text-content">{shares[index]}%</span>
                    </div>
                    <div className="my-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken" aria-hidden>
                      <ProgressFill value={shares[index]} total={100}
                        className={rec.priority === "core" ? "bg-accent" : "bg-accent/55"} />
                    </div>
                    <p className="text-[13px] leading-relaxed text-content-soft">{rec.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          </details>
          <Notice title="为什么进度页的数字可能不同？">
            这里展示初诊的实际正确率。进度中的能力估计会对少量作答作保守调整，阅读还会参考词汇表现。
          </Notice>
        </div>
      </div>
      <a href="#main" className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">
        回到顶部
      </a>
    </div>
  );
}

function DimensionStatus({ result, answered }: { result: DimensionResult; answered: boolean }) {
  const { dimension, status } = result;
  const subjective = dimension === "writing" || dimension === "translation";
  const label = status === "unassessed" ? "尚未有效评估"
    : subjective ? answered ? "待人工复核" : "未作答"
    : status !== "assessed" ? "证据不足" : result.confidence === "low" ? "方向性估计" : "本次表现";
  return (
    <span
      data-testid={status === "unassessed" ? "unassessed-badge" : status !== "assessed" && !subjective ? "insufficient-badge" : undefined}
      className={cn(
        "ml-auto rounded-full px-2.5 py-1 text-xs font-medium",
        subjective && answered ? "bg-warn-soft text-warn" : "bg-surface text-content-soft",
      )}
    >
      {label}
    </span>
  );
}

type Review = DiagnosticOutcome["review"];

function Evidence({ result, review }: { result: DimensionResult; review: Review }) {
  const { dimension, status, skippedItems, gradedItems } = result;
  const subjective = dimension === "writing" || dimension === "translation";
  const answered = review.length;
  const hits = review.filter((item) => item.correct === true).length;
  const check = dimension === "writing"
    ? "核对开头是否表达立场，理由和例子能否支持观点。"
    : "逐句对照中文，检查时间、数量和逻辑关系有无遗漏或误译。";
  return (
    <>
      {subjective ? (
        <p className="text-sm leading-relaxed text-content-soft">
          {answered ? `已保存 ${answered} 份原文，请与批改者一起` : "先独立写一份，再"}{check}
        </p>
      ) : (
        <>
          <div className="tabular flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-content">
            <span>
              {answered ? `答对 ${hits}/${gradedItems} 题` : "暂无有效作答"}
              {skippedItems ? ` · 未答 ${skippedItems} 题` : ""}
            </span>
            {status === "assessed" ? <span className="text-accent">本次正确率 {result.rawScore}%</span> : null}
          </div>
          {status === "assessed" ? (
            <>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-sunken" aria-hidden>
                <ProgressFill value={result.rawScore} total={100} />
              </div>
              <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
                {dimension === "reading" ? "只测了一篇文章，建议用另一篇限时验证。" : "词义和音标题只反映这组题的表现。"}
              </p>
            </>
          ) : (
            <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
              本次有效作答不足 {DIMENSION_EVIDENCE_REQUIREMENTS[dimension].minValidItems} 题，暂不判断强弱。
            </p>
          )}
        </>
      )}
      {answered ? <AnswerReview items={review} /> : null}
    </>
  );
}

function AnswerReview({ items }: { items: Review }) {
  const openResponse = items[0].correct === null;
  return (
    <details name="diagnostic-responses" className="group mt-1 text-sm leading-relaxed [overflow-wrap:anywhere]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-medium text-accent hover:underline">
        {openResponse ? "查看我的原文" : "核对作答和解析"} · {items.length} 题
        <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
      </summary>
      {items[0].dimension === "reading" && items[0].passage ? (
        <p className="prose-reading rounded-md bg-surface p-4 whitespace-pre-wrap text-content" lang="en">
          {items[0].passage}
        </p>
      ) : null}
      <ol className="divide-y divide-edge">
        {items.map((item, i) => (
          <li key={item.id} className="space-y-2 py-4 last:pb-0">
            <p className="text-base font-medium text-content">
              <span className="mr-2 text-accent">{i + 1}.</span>{item.prompt}
            </p>
            {item.passage && item.dimension !== "reading" ? <p>{item.passage}</p> : null}
            <p className={cn(
              "rounded-sm px-3 py-2",
              item.correct === false ? "bg-warn-soft text-warn" : "bg-surface text-content",
            )}>
              {item.correct ? <Check aria-hidden className="mr-1 inline size-4 text-succ" /> : null}
              {item.correct === null ? "我的原文" : item.correct ? "答对" : "我选了"}
              {" · "}<span lang="en" className="whitespace-pre-wrap">{item.response}</span>
            </p>
            {item.correct === false ? <p className="font-medium text-accent">参考答案 · {item.expected}</p> : null}
            {item.explanation ? <p className="text-content-soft">{item.explanation}</p> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}
