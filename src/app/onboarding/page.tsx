import { redirect } from "next/navigation";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getDiagnosticForm } from "@/services/diagnostic";
import { todayISO } from "@/lib/date";
import { Brand } from "@/components/nav/brand";
import { OnboardingForm } from "./onboarding-form";
import styles from "./welcome.module.css";

export const metadata = { title: "开始使用" };
export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const diagnostic = getDiagnosticForm();
  const state = getOnboardingState(await getRepositories());
  if (state.onboarded && state.skillProfile?.basedOnDiagnosticId) redirect("/settings");

  return (
    <div className={styles.layout}>
      <div className={styles.scene}>
        <div className={styles.signature}><Brand /><span lang="en">CET-6 PREP</span></div>
        <p className={styles.motto}>先定目标，<br />再安排每一天<span>。</span></p>
      </div>
      <div className={styles.setup}>
        <div className={styles.inner}>
          <ol aria-label="首次使用步骤" className={styles.steps}>
            <li aria-current="step"><span>1</span>学习设置</li>
            <li><span>2</span>能力诊断</li>
            <li><span>3</span>今日计划</li>
          </ol>
          <header className={styles.header}>
            <h1>先确认三件事</h1>
            <p>选好考期、目标分数和每天的学习时间，以后都能调整。</p>
          </header>
          <OnboardingForm
            existing={state.profile}
            existingGoal={state.goal}
            today={todayISO()}
            diagnosticMinutes={diagnostic.minutes}
            includesListening={diagnostic.includesListening}
            itemCount={diagnostic.items.length}
          />
        </div>
      </div>
    </div>
  );
}
