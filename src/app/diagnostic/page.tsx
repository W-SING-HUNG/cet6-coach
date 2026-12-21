import { redirect } from "next/navigation";
import { Clock3 } from "lucide-react";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { estimateDiagnosticMinutes, getDiagnosticItems } from "@/services/diagnostic";
import { DiagnosticRunner } from "./diagnostic-runner";

export const metadata = { title: "诊断" };
// 依据"是否已完成诊断"做重定向，必须请求时渲染
export const dynamic = "force-dynamic";

export default async function DiagnosticPage() {
  const repos = await getRepositories();
  const state = getOnboardingState(repos);

  if (!state.onboarded || !state.profile) {
    redirect("/onboarding");
  }

  // 已完成诊断 → 直接看结果，避免用户重复作答
  if (state.skillProfile?.basedOnDiagnosticId) {
    redirect("/diagnostic/result");
  }

  const items = getDiagnosticItems();
  const available = items.filter((item) => item.type !== "pending_media").length;

  return (
    <div className="mx-auto w-full max-w-2xl">
      <header className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-[26px] leading-tight font-semibold tracking-tight text-content sm:text-[30px]">
            能力诊断
          </h1>
          <span className="flex items-center gap-1.5 text-sm font-medium text-content-soft">
            <Clock3 aria-hidden className="size-4" /> 约 {estimateDiagnosticMinutes()} 分钟
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-content-soft">
          共 {items.length} 题，{available} 题可作答。遇到不会的题可以跳过，提交前可在答题卡里补答。
        </p>
      </header>

      <DiagnosticRunner
        items={items.map((item) => ({
          id: item.id,
          dimension: item.dimension,
          type: item.type,
          difficulty: item.difficulty,
          prompt: item.prompt,
          passage: item.passage ?? null,
          choices: item.choices ?? null,
          estimatedSeconds: item.estimatedSeconds,
        }))}
      />
      <p className="mt-4 text-center text-[13px] leading-relaxed text-content-faint">
        词汇和阅读按答案核对，写译保留原稿供复核。听力缺少音频，暂不评估。
      </p>
    </div>
  );
}
