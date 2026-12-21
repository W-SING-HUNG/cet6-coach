import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/panel";
import { todayISO } from "@/lib/date";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getStudyCycleView } from "@/services/study-cycle";
import { MockLog } from "../mock-log";

export const dynamic = "force-dynamic";
export const metadata = { title: "整卷登记与复核" };

export default async function MocksPage() {
  const repos = await getRepositories();
  const { onboarded, profile, goal } = getOnboardingState(repos);
  if (!onboarded || !profile) redirect("/onboarding");
  const today = todayISO();
  const view = getStudyCycleView(repos, profile.id, today);
  if (!view?.intensive) redirect("/plan");
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Link href="/plan" className="inline-flex min-h-11 items-center gap-2 text-sm text-content-soft hover:text-accent">
        <ArrowLeft className="size-4" aria-hidden /> 返回阶段计划
      </Link>
      <PageHeader title="整卷登记与复核" />
      <MockLog today={today} cycleId={view.intensive.cycleId} startOn={view.calendar.startOn}
        targetScore={goal?.targetScore} assessment={view.intensive.assessment} guidance={view.intensive.guidance}
        checkpointStart={view.calendar.phases.find((phase) => phase.kind === "checkpoint")?.startOn ?? null}
        endOn={view.calendar.endOn} results={view.intensive.results} />
    </div>
  );
}
