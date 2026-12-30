import Link from "@/components/ui/study-link";
import { redirect } from "next/navigation";
import { ArrowRight, FileStack, BookOpenCheck } from "lucide-react";
import { accountsEnabled } from "@/repositories/sqlite/accounts";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { listCourseCompanionViews } from "@/services/course-companion";
import { coursesDirDisplayLabel } from "@/content/paper/paths";
import { PageHeader, Panel } from "@/components/ui/panel";
import { InstallGuide, ReturnToPractice } from "../library-ui";
import { VideoShelf } from "./video-shelf";
import { todayISO } from "@/lib/date";

export const metadata = { title: "课程" };
export const dynamic = "force-dynamic";

/**
 * 课程列表（Course Companion 的入口）。
 *
 * ── 与真题库的分工 ──
 *
 * 真题库是"内容库里有哪些卷子、它们来自哪里、可信到什么程度"；
 * 这里是"我买过/导入过哪些课程材料"。
 *
 * 课程层**不是**第二个题库（`content/course/types.ts` 的架构约束）：
 * 因此本页不给任何训练入口，也不显示 canonical 链接状态。
 */
export default async function CoursesPage() {
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const views = listCourseCompanionViews(repos, state.profile.id);
  const useHandouts = accountsEnabled() && views.length === 0;
  const today = todayISO();
  const cycle = useHandouts ? repos.studyCycles.getLatest(state.profile.id) : null;
  const active = cycle?.intensiveMinutes && cycle.startOn <= today && today <= cycle.endOn;

  return (
    <div className="flex flex-col gap-6">
      <ReturnToPractice />
      <PageHeader
        title="课程材料"
        lead={useHandouts ? "按科目找视频。用自己的讲义练习时，可在强化专项里保存看到的位置。" : "按科目找视频，或查看已安装的课程包与阅读记录。"}
      />
      <VideoShelf history={repos.records.listGuidedNotes(state.profile.id, "0001-01-01", today)} />

      {views.length === 0 ? (
        <div className="grid items-start gap-5 lg:grid-cols-[1.5fr_1fr]">
          {useHandouts ? <Panel>
            <h2 className="text-base font-semibold">使用自己的讲义</h2>
            <p className="mt-2 text-sm leading-relaxed text-content-soft">在「计划」安排寒假强化。专项学习日从「今日」打开任务，选择本机讲义或录音。训练后保存视频停点和笔记。</p>
            <Link className="member-link mt-3 min-h-11" href={active ? "/today" : "/plan"}>{active ? "查看今日任务" : "查看阶段计划"}</Link>
          </Panel> : <details>
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-content">其他课程包 · 安装说明</summary>
            <InstallGuide kind="course" directory={coursesDirDisplayLabel()} />
          </details>}
          <Panel>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <BookOpenCheck aria-hidden className="size-5 text-accent" />直接练习
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-content-soft">
              还没有课程包也可以学习。内置短课包含阅读、长难句、词汇等方法训练，每次只做两题。
            </p>
            <Link href="/practice/coach" className="group mt-3 inline-flex min-h-11 items-center gap-2 rounded-sm bg-accent-soft px-4 text-sm font-medium text-accent hover:bg-accent/15">
              浏览短课 <ArrowRight aria-hidden className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
            </Link>
          </Panel>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-edge bg-surface-raised">
          {views.map((view, index) => (
            <li
              key={view.courseId}
              className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-5 transition-colors hover:bg-surface ${
                index !== views.length - 1 ? "border-b border-edge" : ""
              }`}
            >
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-content">{view.title}</h2>
                <p className="mt-0.5 text-[12px] text-content-faint">
                  {view.provider}
                  {view.edition ? ` · ${view.edition}` : ""} · v{view.contentVersion} ·{" "}
                  {view.segments.length} 段材料
                </p>
                {/*
                  课程 id 必须可见：它是 `pnpm course:*` 命令的操作对象，
                  而"我导入的是哪一个"只有 id 能唯一回答。用等宽字体 ——
                  它是一个标识符，不是句子。
                */}
                <p className="mt-0.5 font-mono text-[11px] break-all text-content-faint">
                  {view.courseId}
                </p>
                {view.packageTrustworthy ? null : (
                  <p className="mt-1.5 text-[12px] leading-relaxed text-warn">{view.packageIssue}</p>
                )}
              </div>

              <Link
                href={`/practice/courses/${view.courseId}`}
                className="group inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-sm border border-edge-strong bg-surface-raised px-3 text-[13px] font-medium text-content transition-colors hover:border-content-faint"
              >
                打开课程
                <ArrowRight aria-hidden className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {views.length > 0 && <Panel className="bg-surface">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-content">
          <FileStack className="size-4 text-content-faint" />
          为什么正文要一段一段点开
        </h2>
        <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
          你选择段落后，软件会在本机记录阅读请求。若某段涉及模考保留卷，先核对提示，再决定是否查看。
        </p>
      </Panel>}
    </div>
  );
}
