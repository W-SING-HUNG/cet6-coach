import type { ExamGoal, LearnerProfile, SkillProfile, StudyPreferences } from "@/domain/models";
import type { Repositories } from "@/repositories/ports";
import { onboardingSchema, type OnboardingFormValues } from "@/lib/validation";
import { CET6_EXAM_DATE, CET6_EXAM_NAME } from "@/domain/exam-facts";
import { addDays, todayISO } from "@/lib/date";
import { shortenCyclePhases } from "@/domain/study-cycle";

function applyExamDeadline(repos: Repositories, profile: LearnerProfile, goal: ExamGoal) {
  const today = todayISO();
  if (profile.preferences.examCountdownPaused || goal.examDate < today) return;
  const cycle = repos.studyCycles.getLatest(profile.id);
  if (!cycle || cycle.endOn < cycle.startOn || cycle.endOn < goal.examDate) return;
  const endOn = addDays(goal.examDate, -1);
  if (endOn < cycle.startOn) {
    repos.studyCycles.shorten(profile.id, endOn);
    return;
  }
  const startedToday = cycle.startOn <= today && (
    repos.records.getActivity(profile.id, 1, today).some((day) => day.sessions || day.tasksCompleted) ||
    repos.expert.readingActivity(profile.id, today, today).length > 0 ||
    repos.plan.getPlan(profile.id, today)?.tasks.some((task) => task.status === "in_progress")
  );
  const lengths = shortenCyclePhases(cycle, endOn, startedToday ? addDays(today, 1) : today);
  repos.studyCycles.shorten(profile.id, endOn, lengths);
}


export const DEFAULT_ONBOARDING = {
  /**
   * 中性占位称呼，不是任何真实姓名。
   *
   * 不能留空：`onboardingSchema` 要求至少一个字符，空值会让表单永远无法提交
   * （实测：浏览器 E2E 全部卡在等跳转到 /diagnostic）。也不能沿用第一位使用者的
   * 称呼 —— 那会把一个人的身份当成所有安装的默认值。
   */
  displayName: "学习者",
  examName: CET6_EXAM_NAME,
  examDate: CET6_EXAM_DATE,
  /** 中性起点值，不是某个人的目标。schema 要求正整数。 */
  targetScore: 500,
  /** 工作日分钟数的中性起点，使用者可改。 */
  weekdayMinutes: 60,
  /** 周末分钟数的中性起点，使用者可改。 */
  weekendMinutes: 120,
} as const;

export interface OnboardingState {
  onboarded: boolean;
  profile: LearnerProfile | null;
  goal: ExamGoal | null;
  skillProfile: SkillProfile | null;
}

export function getOnboardingState(repos: Repositories): OnboardingState {
  const profile = repos.learner.getProfile();
  if (!profile) {
    return { onboarded: false, profile: null, goal: null, skillProfile: null };
  }
  const goal = repos.learner.getGoal(profile.id);
  return {
    onboarded: goal !== null,
    profile,
    goal,
    skillProfile: repos.skillProfile.get(profile.id),
  };
}

export type OnboardingResult =
  | { ok: true; profile: LearnerProfile; goal: ExamGoal }
  | { ok: false; error: string };

export function completeOnboarding(
  repos: Repositories,
  raw: OnboardingFormValues,
): OnboardingResult {
  const parsed = onboardingSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => i.message).join("；") };
  }
  const values = parsed.data;

  return repos.transaction(() => {
    const existing = repos.learner.getProfile();
    const profile = repos.learner.saveProfile(existing?.id ?? null, {
      displayName: values.displayName,
      preferences: {
        weekdayMinutes: values.weekdayMinutes,
        weekendMinutes: values.weekendMinutes,
        weeklyRestDay: values.weeklyRestDay,
        examCountdownPaused: values.examCountdownPaused ?? existing?.preferences.examCountdownPaused,
      },
      examName: values.examName,
      examDate: values.examDate,
      targetScore: values.targetScore,
    });

    const goal = repos.learner.saveGoal(profile.id, {
      examName: values.examName,
      examDate: values.examDate,
      targetScore: values.targetScore,
    });
    applyExamDeadline(repos, profile, goal);
    return { ok: true, profile, goal };
  });
}

export function updateDisplayName(repos: Repositories, name: string) {
  const displayName = onboardingSchema.shape.displayName.parse(name);
  return repos.transaction(() => {
    const { profile, goal } = getOnboardingState(repos);
    if (!profile || !goal) return null;
    return repos.learner.saveProfile(profile.id, {
      displayName, preferences: profile.preferences,
      examName: goal.examName, examDate: goal.examDate, targetScore: goal.targetScore,
    });
  });
}

export function updateGoal(
  repos: Repositories,
  profileId: string,
  patch: { examName: string; examDate: string; targetScore: number; examCountdownPaused?: boolean },
): OnboardingResult {
  return repos.transaction(() => {
    const existing = repos.learner.getProfile();
    if (!existing || existing.id !== profileId) return { ok: false, error: "请先完成学习设置。" };
    const { examCountdownPaused, ...goalPatch } = patch;
    const goal = repos.learner.updateGoal(profileId, goalPatch);
    const profile = examCountdownPaused === undefined
      ? existing
      : repos.learner.updatePreferences(profileId, { ...existing.preferences, examCountdownPaused });
    applyExamDeadline(repos, profile, goal);
    return { ok: true, profile, goal };
  });
}

export function updatePreferences(
  repos: Repositories,
  profileId: string,
  preferences: StudyPreferences,
): LearnerProfile {
  return repos.learner.updatePreferences(profileId, preferences);
}
