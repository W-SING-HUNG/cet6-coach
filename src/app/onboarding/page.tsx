import { redirect } from "next/navigation";
import { getRepositories, getViewer } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getDiagnosticForm } from "@/services/diagnostic";
import { todayISO } from "@/lib/date";
import { EntryFrame } from "@/components/nav/entry-frame";
import { OnboardingForm } from "./onboarding-form";
import styles from "./welcome.module.css";

export const metadata = { title: "开始使用" };
export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const diagnostic = getDiagnosticForm();
  const state = getOnboardingState(await getRepositories());
  if (state.onboarded && state.skillProfile?.basedOnDiagnosticId) redirect("/settings");

  return (
    <EntryFrame setup member={Boolean(await getViewer())}>
      <ol aria-label="首次使用步骤" className={styles.steps}>
        <li aria-current="step"><span>1</span>学习设置</li>
        <li><span>2</span>能力诊断</li>
        <li><span>3</span>今日计划</li>
      </ol>
      <header className={styles.header}>
        <h1>先确认三件事</h1>
        <p>考期、分数和每周安排都能随时调整。</p>
      </header>
      <OnboardingForm
        existing={state.profile}
        existingGoal={state.goal}
        today={todayISO()}
        diagnosticMinutes={diagnostic.minutes}
        includesListening={diagnostic.includesListening}
        itemCount={diagnostic.items.length}
      />
    </EntryFrame>
  );
}
