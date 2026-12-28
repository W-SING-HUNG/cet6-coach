import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/panel";
import { MOCK_STANDARD } from "@/domain/full-mock";
import { addDays, todayISO } from "@/lib/date";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { DiagnosticAnalysis } from "./diagnostic-analysis";
import { Overview } from "./overview";
import { ProgressTabs } from "./progress-tabs";
import { TrainingRecords } from "./training-records";

export const metadata = { title: "进度" };
export const dynamic = "force-dynamic";

export default async function ProgressPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const selected = tab === "records" || tab === "analysis" ? tab : "summary";
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  // Only the selected view reads its records. All date ranges share one local day.
  const today = todayISO();
  const data = {
    repos, today, profileId: state.profile.id, skillProfile: state.skillProfile,
    recentFrom: addDays(today, 1 - MOCK_STANDARD.windowDays),
  };
  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <PageHeader title="进度" aside={<ProgressTabs selected={selected} />} />
      {selected === "summary" && <Overview {...data} />}
      {selected === "records" && <TrainingRecords {...data} />}
      {selected === "analysis" && <DiagnosticAnalysis {...data} />}
    </div>
  );
}

export type { DiagnosticDimension } from "@/domain/types";
