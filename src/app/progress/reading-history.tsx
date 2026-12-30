import Link from "@/components/ui/study-link";
import { summarize } from "@/domain/expert-training";
import { isProductionRealPaper, PAPER_SOURCE_KIND_LABELS, SECTION_LABELS, type PaperSectionType } from "@/domain/paper";
import { formatISODate } from "@/lib/date";
import type { ExpertRepository, Repositories } from "@/repositories/ports";
import { formatPaperTitle } from "@/services/reading-training-view";

export function ReadingHistory({
  repos,
  history,
}: {
  repos: Pick<Repositories, "expert" | "papers">;
  history: ReturnType<ExpertRepository["listCompletedReadingRuns"]>;
}) {
  return (
    <section aria-labelledby="reading-history-heading">
      <h2 id="reading-history-heading" className="text-[15px] font-semibold tracking-tight text-content">
        最近完成的阅读训练
      </h2>
      {history.length === 0 ? (
        <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
          交卷后可在这里查看结果。<Link href="/practice/papers" className="text-accent underline underline-offset-2">去真题库</Link>
        </p>
      ) : (
        <>
          <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-content-soft">
            首次记录和重练分开标记。重练的对错只反映你这次在原题上的表现。
          </p>
          <ul className="mt-3 divide-y divide-edge overflow-hidden rounded-md border border-edge bg-surface-raised">
            {history.map(({ run, repeated }) => {
              const paper = repos.papers.getPaper(run.paperId);
              const title = paper ? formatPaperTitle(paper) : "试卷";
              const section = SECTION_LABELS[run.sectionType as PaperSectionType] ?? "阅读";
              const { correct, incorrect, skipped } = summarize(repos.expert.listEventsForRun(run.id));
              return (
                <li key={run.id} className="flex flex-wrap items-start justify-between gap-2 px-3.5 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[13.5px] font-medium text-content">{title} · {section}</h3>
                      <span className="rounded-sm border border-edge bg-surface px-1.5 py-px text-[12px] text-content-soft">
                        {repeated ? "重练" : "首次记录"}
                      </span>
                      {paper && !isProductionRealPaper(paper.sourceKind) ? (
                        <span className="text-[12px] font-medium text-content-soft">{PAPER_SOURCE_KIND_LABELS[paper.sourceKind]}</span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-[12.5px] text-content-soft">
                      {run.submittedAt ? <time dateTime={run.submittedAt}>{formatISODate(new Date(run.submittedAt))} · </time> : null}
                      答对 {correct} · 答错 {incorrect} · 未作答 {skipped}
                    </p>
                  </div>
                  {paper ? (
                    <Link
                      href={`/practice/papers/${encodeURIComponent(run.paperId)}`}
                      className="inline-flex min-h-8 shrink-0 items-center text-[13px] text-accent underline underline-offset-2"
                      aria-label={`查看试卷 ${title}`}
                    >
                      查看试卷
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
