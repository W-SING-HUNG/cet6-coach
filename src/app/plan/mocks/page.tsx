import Link from "@/components/ui/study-link";
import { redirect } from "next/navigation";
import { ArrowLeft, ArrowRight, CalendarDays, ClipboardCheck } from "lucide-react";
import { PageHeader, Panel } from "@/components/ui/panel";
import { formatDisplayDate, todayISO } from "@/lib/date";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getStudyCycleView } from "@/services/study-cycle";
import { MockCriteria } from "../mock-criteria";
import { MockLog } from "../mock-log";

export const dynamic = "force-dynamic";
export const metadata = { title: "整卷登记与复核" };

export default async function MocksPage() {
  const repos = await getRepositories();
  const { onboarded, profile, goal } = getOnboardingState(repos);
  if (!onboarded || !profile) redirect("/onboarding");
  const today = todayISO();
  const view = getStudyCycleView(repos, profile.id, today);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Link href="/plan" className="inline-flex min-h-11 items-center gap-2 text-sm text-content-soft hover:text-accent">
        <ArrowLeft className="size-4" aria-hidden /> 返回阶段计划
      </Link>
      <PageHeader title="整卷登记与复核" />
      {view?.intensive ? (
        <MockLog today={today} cycleId={view.intensive.cycleId} startOn={view.calendar.startOn}
          targetScore={goal?.targetScore} assessment={view.intensive.assessment} guidance={view.intensive.guidance}
          checkpointStart={view.calendar.phases.find((phase) => phase.kind === "checkpoint")?.startOn ?? null}
          endOn={view.calendar.endOn} results={view.intensive.results} />
      ) : (
        <>
          <Panel aria-labelledby="mock-setup" className="space-y-3">
            <h2 id="mock-setup" className="flex items-center gap-2 text-lg font-semibold">
              <CalendarDays aria-hidden className="size-5 text-accent" /> 在寒假强化计划中登记
            </h2>
            <p className="text-sm leading-relaxed text-content-soft">
              {view?.calendar.state === "active"
                ? <>本轮四周阅读到 {formatDisplayDate(view.calendar.endOn)} 结束。下一轮选择「寒假强化」，就能登记整卷。</>
                : view?.calendar.state === "upcoming"
                  ? "已预约四周阅读。开始前可在计划页展开「调整开始日期」，改选「寒假强化」。"
                  : "先在阶段计划中选择「寒假强化」，从计划开始日就能登记纸质整卷的成绩。"}
            </p>
            <Link href={view && view.calendar.state !== "ended" ? "/plan" : "/plan#start-cycle"}
              className="coach-button inline-flex min-h-11 items-center gap-2 rounded-sm bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-hover">
              {view?.calendar.state === "active" ? "查看本轮计划" : view?.calendar.state === "upcoming" ? "查看预约" : "设置阶段计划"}
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          </Panel>
          <Panel aria-labelledby="mock-preview" className="space-y-4">
            <h2 id="mock-preview" className="flex items-center gap-2 text-base font-semibold">
              <ClipboardCheck aria-hidden className="size-5 text-accent" /> 整卷验收标准
            </h2>
            <MockCriteria targetScore={goal?.targetScore} />
          </Panel>
        </>
      )}
    </div>
  );
}
