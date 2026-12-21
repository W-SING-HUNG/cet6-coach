import { notFound, redirect } from "next/navigation";
import { getRepositories } from "@/lib/study-request";
import { todayISO } from "@/lib/date";
import { getCoachLesson } from "@/services/coach";
import { getOnboardingState } from "@/services/onboarding";
import { CoachExercise } from "./exercise";

export const metadata = { title: "跟练短课" };
export const dynamic = "force-dynamic";

export default async function LessonPage({ params }: { params: Promise<{ lessonId: string }> }) {
  const { lessonId } = await params;
  const repos = await getRepositories();
  const { profile, onboarded } = getOnboardingState(repos);
  if (!profile || !onboarded) redirect("/onboarding");
  const view = getCoachLesson(repos, profile.id, lessonId, todayISO());
  if (!view) notFound();
  return <CoachExercise key={view.id} initial={view} />;
}
