import Link from "@/components/ui/study-link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ArrowUpRight, BookOpen, Files } from "lucide-react";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getCourseCompanionView } from "@/services/course-companion";
import {
  COURSE_SEGMENT_KIND_LABELS,
  type CourseSegmentKind,
} from "@/domain/course";
import { PageHeader, Panel } from "@/components/ui/panel";
import { Notice } from "@/components/ui/states";
import { RevealSegmentButton } from "./reveal-button";

export const dynamic = "force-dynamic";

/**
 * 课程伴随页（Course Companion）—— 课程 → 材料 → 段 的完整层级。
 *
 * ── 这个页面在说什么 ──
 *
 *    "我的课程里有哪些材料，每一段现在是什么状态。"
 *
 * 它刻意**不**在页面加载时把正文渲染出来。正文只经一个 POST 端点
 * 在学习者显式确认后下发 —— 那条边界见 `reveal-button.tsx` 与
 * `src/app/api/course/reveal/route.ts`。
 *
 * ── 三件事必须同时可见（P1 产品范围）──
 *
 * 1. **层级**：段按所属材料分组，保留 manifest 声明的顺序；
 * 2. **来源**：每段给出页码范围，没有锚点时如实说"未登记页码"；
 * 3. **关联**：已核验的 canonical 链接及其当前可用性；目标真题是否可训练、
 *    是否被设为模考保留 —— 后者要在揭示**之前**就明确警告。
 *
 * 课程层不是第二个题库，因此本页不给"开始训练"入口；
 * 它只说明"这段材料对应哪份真题的哪个部分"。
 */
export default async function CourseCompanionPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = await params;
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const view = getCourseCompanionView(repos, state.profile.id, courseId);
  if (!view) notFound();

  const potentialCount = view.segments.filter(
    (segment) => segment.contactState !== "not_contacted",
  ).length;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 [overflow-wrap:anywhere]">
      <Link
        href="/practice/courses"
        className="inline-flex min-h-10 w-fit items-center gap-2 text-sm font-medium text-content-soft transition-colors hover:text-content"
      >
        <ArrowLeft className="size-3.5" />
        返回课程
      </Link>

      <PageHeader
        eyebrow={`课程材料 · ${view.provider}${view.edition ? ` · ${view.edition}` : ""}`}
        title={view.title}
        lead={
          view.segments.length > 0
            ? `这份课程共 ${view.segments.length} 段材料。点「看这段」并确认后才会读取正文，阅读请求会保存在本机。`
            : "这份课程当前没有可阅读的段。"
        }
        aside={<span className="font-mono text-[12px] text-content-faint">v{view.contentVersion}</span>}
      />

      {view.packageTrustworthy ? null : (
        <Notice tone="warn" title="这个课程包当前不可读">
          <p>{view.packageIssue ?? "无法确认课程包与索引一致，因此不提供正文。"}</p>
        </Notice>
      )}

      {view.packageTrustworthy && potentialCount > 0 ? (
        <Notice tone="info" title="其中几段你此前接触过">
          其中 {potentialCount} 段有阅读记录。你可能已见过相关题目，请注意核对模考用卷。
        </Notice>
      ) : null}

      {view.segments.length === 0 ? null : (
        <div className="flex flex-col gap-6">
          {view.materials.length > 1 ? (
            <nav aria-label="跳至课程材料" className="flex flex-wrap gap-2">
              {view.materials.map((material, index) => (
                <a key={material.materialId} href={`#course-section-${index}`}
                  className="inline-flex min-h-10 items-center gap-2 rounded-sm border border-edge bg-surface-raised px-3 text-sm font-medium text-content-soft transition-colors hover:border-accent/40 hover:text-accent">
                  <Files aria-hidden className="size-4 shrink-0" />{material.title}
                </a>
              ))}
            </nav>
          ) : null}
          {view.materials.map((material, index) => (
            <section key={material.materialId} id={`course-section-${index}`} className="scroll-mt-24" aria-labelledby={`material-${material.materialId}`}>
              <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2
                  id={`material-${material.materialId}`}
                  className="text-lg font-semibold tracking-tight text-content"
                >
                  {material.title}
                </h2>
                <span className="text-[12px] text-content-faint">
                  {material.segments.length} 段
                  {material.representations.length > 0
                    ? ` · ${material.representations.length} 种文件形态`
                    : ""}
                </span>
              </div>

              <ul className="flex flex-col gap-3">
                {material.segments.map((segment) => (
                  <li key={segment.segmentId} data-segment-id={segment.segmentId}>
                    <Panel className="transition-colors focus-within:border-accent/40">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h3 className="text-base font-semibold text-content">{segment.title}</h3>
                        <span className="text-[12px] text-content-faint">
                          {COURSE_SEGMENT_KIND_LABELS[segment.kind as CourseSegmentKind] ?? segment.kind}
                        </span>
                        <span className="text-[12px] text-content-faint">{segment.anchorLabel}</span>
                      </div>

                      <p className="mt-1.5 text-[12px] text-content-faint">
                        {describeChannels(segment.channels)}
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

                      <Link
                        href={`/practice/courses/${view.courseId}/segment/${segment.segmentId}`}
                        className="group mt-1.5 inline-flex min-h-10 items-center gap-1.5 text-[13px] font-medium text-accent hover:underline"
                      >
                        单独打开这一段
                        <ArrowUpRight aria-hidden className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5" />
                      </Link>
                    </Panel>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <Panel className="bg-surface">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-content">
          <BookOpen className="size-4 text-content-faint" />
          课程材料与真题的关系
        </h2>
        <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
          若讲义涉及模考保留卷，打开正文前会提示可能提前看到的内容。
          已核验的对应关系会在阅读前提示。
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
  return `包含：${labels.join("、")}`;
}
