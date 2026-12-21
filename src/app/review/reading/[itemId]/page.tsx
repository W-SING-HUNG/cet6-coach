import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { SourceKindBadge, VerificationBadge } from "@/app/practice/papers/badges";
import { PageHeader } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/states";
import { todayISO } from "@/lib/date";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getPlannedReadingReview } from "@/services/plan";
import { getReadingRetest } from "@/services/reading-retest";
import { RetestExercise } from "./retest-exercise";

export const metadata = { title: "阅读错题复做" };
export const dynamic = "force-dynamic";

export default async function ReadingRetestPage({
  params,
  searchParams,
}: {
  params: Promise<{ itemId: string }>;
  searchParams: Promise<{ taskId?: string | string[] }>;
}) {
  const [{ itemId }, { taskId }] = await Promise.all([params, searchParams]);
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const today = todayISO();
  const profileId = state.profile.id;
  const plannedReview = typeof taskId === "string" ? getPlannedReadingReview(repos, profileId, taskId, today) : null;
  const assigned = plannedReview?.pending.some((item) => item.id === itemId);
  const exercise = taskId !== undefined && !assigned
    ? { status: "unavailable" as const, message: "这道题已不在今日复做安排中。请返回查看最新任务。" }
    : getReadingRetest(repos, profileId, itemId, today);
  const backHref = plannedReview ? `/review?taskId=${encodeURIComponent(plannedReview.task.id)}` : taskId === undefined ? "/review" : "/today";
  const backLabel = plannedReview ? "回到今日复做" : taskId === undefined ? "回到复习队列" : "回到今日计划";

  return (
    <div className="flex flex-col gap-5">
      <Link
        href={backHref}
        prefetch={false}
        className="inline-flex min-h-10 w-fit items-center gap-2 text-sm font-medium text-content-soft transition-colors hover:text-accent"
      >
        <ArrowLeft aria-hidden="true" className="size-4" /> {backLabel}
      </Link>

      {exercise.status === "ready" ? (
        <>
          <PageHeader
            title={plannedReview ? "今日阅读复做" : "阅读错题复做"}
            lead={exercise.label}
            aside={
              <div className="flex flex-wrap gap-2">
                <SourceKindBadge kind={exercise.sourceKind} />
                <VerificationBadge status={exercise.verificationStatus} />
              </div>
            }
          />
          <RetestExercise
            key={`${exercise.attemptKey}:${plannedReview?.task.id ?? ""}`}
            attemptKey={exercise.attemptKey}
            itemId={itemId}
            taskId={plannedReview?.task.id}
            progress={plannedReview ? { answered: plannedReview.answered, total: plannedReview.total } : undefined}
            group={exercise.group}
            question={exercise.question}
          />
        </>
      ) : (
        <>
          <PageHeader title={taskId === undefined ? "阅读错题复做" : "今日阅读复做"} />
          <EmptyState title="暂时无法复做这道题" description={exercise.message} />
        </>
      )}
    </div>
  );
}
