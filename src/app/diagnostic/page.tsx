import { redirect } from "next/navigation";
import { getRepositories, getViewer } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getDiagnosticForm } from "@/services/diagnostic";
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

  return <DiagnosticRunner {...getDiagnosticForm()} member={Boolean(await getViewer())} />;
}
