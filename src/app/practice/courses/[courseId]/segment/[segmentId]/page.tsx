import Link from "@/components/ui/study-link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, BookOpen, Eye, FileStack } from "lucide-react";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getCourseCompanionView } from "@/services/course-companion";
import { COURSE_SEGMENT_KIND_LABELS } from "@/domain/course";
import { PageHeader, Panel } from "@/components/ui/panel";
import { Notice } from "@/components/ui/states";
import { RevealSegmentButton } from "../../reveal-button";

export const dynamic = "force-dynamic";

export default async function CourseSegmentPage({
  params,
}: {
  params: Promise<{ courseId: string; segmentId: string }>;
}) {
  const { courseId, segmentId } = await params;
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const view = getCourseCompanionView(repos, state.profile.id, courseId);
  if (!view) notFound();

  const segment = view.segments.find((item) => item.segmentId === segmentId);
  if (!segment) notFound();

  /** 这一段所属的材料分组（用于"返回上一级"的面包屑）。 */
  const material = view.materials.find((group) =>
    group.segments.some((item) => item.segmentId === segmentId),
  );

  return (
    /*
     * 窄阅读栏是**本页自己的排版选择**（长文阅读不宜过宽），
     * 但 gutter 与上下留白由共享画布 `.app-canvas` 统一给出 ——
     * 因此这里不再写 `px-*` / `py-*`，否则网格会与全局 gutter 叠加成双重留白。
     */
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 [overflow-wrap:anywhere]">
      <Link
        href={`/practice/courses/${courseId}`}
        className="inline-flex min-h-10 w-fit items-center gap-2 text-sm font-medium text-content-soft transition-colors hover:text-content"
      >
        <ArrowLeft className="size-3.5" />
        返回{material ? `「${material.title}」` : "课程"}
      </Link>

      <PageHeader
        eyebrow={`${view.title} · ${
          COURSE_SEGMENT_KIND_LABELS[segment.kind as keyof typeof COURSE_SEGMENT_KIND_LABELS] ?? segment.kind
        }`}
        title={segment.title}
        lead={
          segment.anchorLabel === null
            ? "课程包没有登记这段材料的源页码。"
            : `位于源材料 ${segment.anchorLabel}。正文不会随页面一起加载，确认后才会读取。`
        }
        aside={<span className="font-mono text-[12px] text-content-faint">v{view.contentVersion}</span>}
      />

      {view.packageTrustworthy ? null : (
        <Notice tone="warn" title="这个课程包当前不可读">
          <p>{view.packageIssue ?? "无法确认课程包与索引一致，因此不提供正文。"}</p>
        </Notice>
      )}

      <Panel>
        <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight text-content">
          <FileStack aria-hidden className="size-5 text-accent" />
          这段材料对应的真题
        </h2>

        {segment.linkedPapers.length === 0 ? (
          <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
            目前没有已核验的对应关系指向某份真题。未匹配是合法状态，你仍可阅读可用的课程材料。
          </p>
        ) : (
          <ul className="mt-2.5 flex flex-col gap-2">
            {segment.linkedPapers.map((paper) => (
              <li
                key={paper.paperId}
                className="rounded-md border border-edge bg-surface px-4 py-3"
              >
                <p className="text-[13px] font-medium text-content">{paper.targetLabel}</p>
                <p className="mt-1 text-[12px] leading-relaxed text-content-soft">
                  {paper.reservedForMock ? (
                    <span className="font-medium text-warn">
                      这份卷子被你设为模考保留 —— 阅读这段材料会被记为一次接触，
                      让它不再满足「严格未见模考」的前提。
                    </span>
                  ) : paper.trainable ? (
                    <>这份卷子在训练池，可以直接练。</>
                  ) : (
                    <>这份卷子当前不可开始训练。</>
                  )}
                </p>
                {paper.trainable ? (
                  <Link
                    href={`/practice/papers/${paper.paperId}`}
                    className="mt-1.5 inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-accent underline-offset-2 hover:underline"
                  >
                    <BookOpen className="size-3.5" />
                    去看这份真题
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {/*
        ── 揭示区 ──

        与课程页内联组件是**同一个**组件、同一条 POST、同一道服务端
        风险重确认。段级页面额外把确认面板放在更显眼的位置。
      */}
      <Panel>
        <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight text-content">
          <Eye aria-hidden className="size-5 text-accent" />
          阅读正文
        </h2>
        <p className="mt-1.5 text-[12px] text-content-faint">
          包含：{describeChannels(segment.channels)}
        </p>

        {view.packageTrustworthy ? (
          <RevealSegmentButton
            courseId={segment.courseId}
            segmentId={segment.segmentId}
            courseContentVersion={segment.courseContentVersion}
            contactState={segment.contactState}
            linkedPapers={segment.linkedPapers}
            riskFingerprint={segment.riskFingerprint}
            requiresConfirmation={segment.requiresConfirmation}
          />
        ) : null}
      </Panel>

      <Panel className="bg-surface">
        <h2 className="text-base font-semibold tracking-tight text-content">下一步，换题验证</h2>
        <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
          在练习页找一道没见过的同类题，独立完成后再核对答案。
        </p>
      </Panel>
    </div>
  );
}

function describeChannels(
  channels: Array<"text" | "transcript" | "referenceTranslation" | "notes">,
): string {
  if (channels.length === 0) return "这一段没有正文内容。";
  const labels = channels.map((channel) => {
    switch (channel) {
      case "text":
        return "正文";
      case "transcript":
        return "文字稿";
      case "referenceTranslation":
        return "参考译文";
      case "notes":
        return "讲解";
    }
  });
  return labels.join("、");
}
