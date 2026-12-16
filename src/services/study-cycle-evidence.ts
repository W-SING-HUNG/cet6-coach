import type { TrainableReadingSection } from "@/domain/expert-training";
import { SECTION_LABELS } from "@/domain/paper";
import type { StudyCyclePhase, StudyCyclePhaseKind } from "@/domain/study-cycle";
import type { ISODate } from "@/domain/types";
import { diffDays } from "@/lib/date";
import type { Repositories } from "@/repositories/ports";
import { formatPaperTitle } from "./reading-training-view";

export interface StudyCycleSection {
  paperId: string;
  sectionId: string;
  sectionType: TrainableReadingSection;
  sourceKind: "real_past_paper" | "test_fixture";
  label: string;
  correct: number;
  total: number;
  durationSeconds: number | null;
}

export interface StudyCycleEvidence {
  phases: Array<{
    kind: StudyCyclePhaseKind;
    recordedMinutes: number;
    activeDays: number;
    activeToday: boolean;
    firstSections: number;
    completedTasks: number;
    sections: StudyCycleSection[];
  }>;
  baseline: StudyCycleSection | null;
  checkpoint: StudyCycleSection | null;
  comparable: boolean;
}

/** 用全量交卷历史判定首答，按本地日期把本轮的训练量与首答结果放回各自阶段。 */
export function getStudyCycleEvidence(
  repos: Repositories,
  profileId: string,
  phases: readonly StudyCyclePhase[],
  today: ISODate,
): StudyCycleEvidence {
  const from = phases[0]?.startOn ?? today;
  const endOn = phases.at(-1)?.endOn ?? today;
  const through = today < endOn ? today : endOn;
  const started = phases.length > 0 && from <= through;
  const activity = started ? repos.records.getActivity(profileId, diffDays(from, through) + 1, through) : [];
  const reading = started ? repos.expert.readingActivity(profileId, from, through) : [];
  const readingDays = new Map(reading.map((day) => [day.date, day]));
  const results = started ? repos.expert.listFirstReadingResults(profileId, from, through) : [];

  const observations = phases.map(({ kind, startOn, endOn }) => {
    let recordedMinutes = 0;
    let activeDays = 0;
    let activeToday = false;
    let completedTasks = 0;
    for (const day of activity) {
      if (day.date < startOn || day.date > endOn) continue;
      const paper = readingDays.get(day.date);
      recordedMinutes += day.minutes + Math.round((paper?.durationSeconds ?? 0) / 60);
      completedTasks += day.tasksCompleted;
      if (day.sessions > 0 || day.tasksCompleted > 0 || paper) {
        activeDays++;
        if (day.date === today) activeToday = true;
      }
    }

    // 上一阶段打开、这一阶段交卷的材料会计入活动量，不能当作本阶段的新题。
    const sections = results
      .filter((result) => result.startedOn >= startOn && result.date >= startOn && result.date <= endOn)
      .map((result): StudyCycleSection => {
        const prefix = result.sourceKind === "test_fixture" ? "测试夹具 · " : "";
        return {
          paperId: result.paperId,
          sectionId: result.sectionId,
          sectionType: result.sectionType,
          sourceKind: result.sourceKind,
          label: `${prefix}${formatPaperTitle(result)} · ${SECTION_LABELS[result.sectionType]}`,
          correct: result.correct,
          total: result.total,
          durationSeconds: result.durationSeconds,
        };
      });
    return { kind, recordedMinutes, activeDays, activeToday, completedTasks, firstSections: sections.length, sections };
  });

  // 以交卷次序选择首个可比组合，避免按成绩挑选有利的复测记录。
  const baselines = observations.find((phase) => phase.kind === "baseline")?.sections ?? [];
  const checkpoints = observations.find((phase) => phase.kind === "checkpoint")?.sections ?? [];
  for (const baseline of baselines) {
    const checkpoint = checkpoints.find((item) =>
      item.sectionType === baseline.sectionType && item.paperId !== baseline.paperId &&
      item.sourceKind === baseline.sourceKind
    );
    if (checkpoint) return { phases: observations, baseline, checkpoint, comparable: true };
  }
  return {
    phases: observations,
    baseline: baselines[0] ?? null,
    checkpoint: checkpoints[0] ?? null,
    comparable: false,
  };
}
