import Link from "@/components/ui/study-link";
import { ArrowRight, Info } from "lucide-react";
import { needsHumanReview, objectiveTags, practiceTagLabel } from "@/domain/profile-evidence";
import { objectiveSummary } from "@/domain/scoring";
import { DIMENSION_LABELS } from "@/domain/types";
import { getDiagnosticOutcome } from "@/services/diagnostic";
import type { ProgressView } from "./progress-view";

export function DiagnosticAnalysis({ repos, profileId, skillProfile }: ProgressView) {
  const outcome = getDiagnosticOutcome(repos, profileId);
  const attempts = repos.records.listRecentAttempts(profileId, 60);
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

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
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
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 text-[13px] text-content-soft">
              <p className="pt-1">答对比例只统计有效作答。</p>
              <Link href="/diagnostic/result" className="inline-flex min-h-11 items-center gap-1 font-medium text-accent hover:underline">
                查看诊断依据和建议 <ArrowRight size={15} aria-hidden />
              </Link>
            </div>
          </section>
        ) : (
          <section className="coach-panel rounded-lg border border-edge bg-surface-raised p-4 sm:p-5">
            <h2 className="text-base font-semibold">还没有入门诊断结果</h2>
            <p className="mt-2 text-sm leading-relaxed text-content-soft">完成诊断后，可以查看各维度的作答情况和复查建议。</p>
            <Link href="/diagnostic" className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent hover:underline">
              前往诊断 <ArrowRight size={15} aria-hidden />
            </Link>
          </section>
        )}

        <section aria-labelledby="errors-heading">
          <h2 id="errors-heading" className="text-base font-semibold tracking-tight text-content">
            日常练习中的错题标签
          </h2>
          {topErrors.length > 0 && (
            <p className="mt-1.5 text-[13px] leading-relaxed text-content-soft">
              统计最近 60 条作答中的客观错题。同一组题可能出现多次，具体错因请回看原题核实。
            </p>
          )}
          {topErrors.length === 0 ? (
            <p className="mt-3 rounded-md border border-edge bg-surface-raised px-4 py-3.5 text-[13px] leading-relaxed text-content-soft">
              最近的日常练习中，暂无带标签的客观错题。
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
                  <span className="min-w-0 flex-1 break-words text-[13px] text-content-soft">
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

      <aside className="flex min-w-0 flex-col gap-4 sm:gap-5">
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
  );
}
