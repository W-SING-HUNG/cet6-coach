import type { StudyCycle, StudyPreferences } from "@/domain/models";
import { encodeReadingTarget } from "@/domain/reading-target";
import { buildStudyCycleCalendar, type StudyCycleCalendar } from "@/domain/study-cycle";
import { formatISODate } from "@/lib/date";
import type { Repositories } from "@/repositories/ports";
import type { ReadingTargetCandidate } from "./reading-plan";
import { getStudyCycleEvidence, type StudyCycleEvidence, type StudyCycleSection } from "./study-cycle-evidence";

type CycleDates = Pick<StudyCycle, "profileId" | "startOn" | "endOn" | "phaseLengths" | "intensiveMinutes"> &
  Partial<Pick<StudyCycle, "id">>;

export function cycleCalendar(
  repos: Repositories,
  cycle: CycleDates,
  today: string,
  preferences: StudyPreferences,
  todayMinutes?: number,
) {
  const overrides = new Map<string, number>();
  if (cycle.id && cycle.intensiveMinutes) {
    for (const day of repos.studyCycles.listDayOverrides(cycle.profileId, cycle.id)) {
      overrides.set(day.date, day.minutes);
    }
  }
  for (const day of repos.studyCycles.listDailyBudgets(cycle.profileId, cycle.startOn, cycle.endOn)) {
    // 已过去的日期使用当天保存的预算，避免新设置改写已记录的学习日。
    if (day.date < today) overrides.set(day.date, day.availableMinutes);
    else if (day.todayMinutesOverride !== null) overrides.set(day.date, day.todayMinutesOverride);
    else if (day.date === today) overrides.delete(day.date); // 今天已主动恢复常规时间。
  }
  if (todayMinutes !== undefined) overrides.set(today, todayMinutes);
  return buildStudyCycleCalendar({ ...cycle, today, preferences, overrides });
}

export function cycleContext(
  repos: Repositories,
  cycle: CycleDates,
  today: string,
  preferences: StudyPreferences,
) {
  const calendar = cycleCalendar(repos, cycle, today, preferences);
  const evidence = getStudyCycleEvidence(repos, cycle.profileId, calendar.phases, today);
  return { calendar, evidence };
}

type ReadingAnchor = Pick<ReadingTargetCandidate, "paperId" | "sectionType" | "sourceKind">;

function matches(anchor: ReadingAnchor, other: ReadingTargetCandidate) {
  return anchor.paperId !== other.paperId && anchor.sectionType === other.sectionType &&
    anchor.sourceKind === other.sourceKind;
}

/** 有错题时给出具体练习建议，样本有限，只描述这次答题。 */
export function baselinePracticeFocus(evidence: StudyCycleEvidence): StudyCycleSection | null {
  const baselines = evidence.phases.find((entry) => entry.kind === "baseline")?.sections ?? [];
  const missed = baselines.filter((section) => section.correct < section.total);
  return missed.sort((a, b) => a.correct / a.total - b.correct / b.total)[0] ?? null;
}

/**
 * 为换题练习和复测各留一项仍可首答的材料。仅影响自动排课，用户可自行选题，
 * 调整训练池或导入试卷后再按实际剩余材料选择。模考保留卷不进入候选。
 */
export function cycleReadingSelection(
  repos: Repositories,
  profileId: string,
  calendar: StudyCycleCalendar,
  evidence: StudyCycleEvidence,
  candidates: ReadingTargetCandidate[],
  todayBudget: number,
) {
  const phase = calendar.currentPhase!;
  const submitted = new Set(repos.expert.listSubmittedReadingSections(profileId)
    .flatMap((row) => [encodeReadingTarget(row.paperId, row.sectionId), encodeReadingTarget(row.paperId, row.sectionType)]));
  const fresh = candidates.filter((candidate) => {
    if (submitted.has(candidate.refId) || submitted.has(encodeReadingTarget(candidate.paperId, candidate.sectionType)) ||
        candidate.questionCount < 1 ||
        (candidate.sourceKind !== "real_past_paper" && candidate.sourceKind !== "test_fixture")) return false;
    if (candidate.lastRunStatus === null) return true;
    if (candidate.lastRunStatus !== "in_progress") return false;
    const paper = repos.papers.getPaper(candidate.paperId);
    const run = paper && repos.expert.findInProgressRun(profileId, candidate.paperId, paper.contentVersion, candidate.sectionId);
    return run && formatISODate(new Date(run.startedAt)) >= phase.startOn;
  });
  const first = fresh.filter((candidate) => candidate.lastRunStatus === null);
  const preferFitting = (choices: ReadingTargetCandidate[]) =>
    choices.find((candidate) => candidate.minutes <= todayBudget) ?? choices[0] ?? null;

  // 首测优先选有同题型对照卷的任务。若时间允许，优先覆盖分值更高的阅读大题。
  const paired = fresh.filter((item) => first.some((other) => matches(item, other)));
  const checkpoint = calendar.phases.find((entry) => entry.kind === "checkpoint");
  const canFitCheckpoint = (item: ReadingTargetCandidate) => checkpoint &&
    calendar.days.some((day) => day.date >= checkpoint.startOn && day.availableMinutes >= item.minutes);
  const fitsCheckpoint = paired.filter(canFitCheckpoint);
  const pool = fitsCheckpoint.length ? fitsCheckpoint : paired.length ? paired : fresh;
  const baselineOptions = pool.slice().sort((a, b) =>
    a.priorityRank - b.priorityRank || b.minutes - a.minutes);
  const baselines = evidence.phases.find((item) => item.kind === "baseline")?.sections ?? [];
  const pendingBaseline = phase.kind === "baseline" ? preferFitting(baselineOptions) : null;
  const anchors = baselines.length ? baselines : pendingBaseline ? [pendingBaseline] : [];
  // 和结果对照保持同一顺序。后来在摸底周做的其他题型不能抢走第一组题的复测卷。
  const matching = anchors.flatMap((anchor) => fresh.filter((item) => matches(anchor, item)));
  const reserved = new Set<string>();
  const phaseDone = evidence.phases.some((entry) => entry.kind === phase.kind && entry.firstSections > 0);
  let focus: ReadingTargetCandidate | null = null;
  let needsFresh = false;
  if (phase.kind === "checkpoint") {
    needsFresh = baselines.length ? !evidence.comparable : !phaseDone;
    if (needsFresh) focus = preferFitting(baselines.length ? matching : fresh);
  } else {
    const finalOptions = anchors.length ? matching : first;
    const untouched = finalOptions.filter((item) => item.lastRunStatus === null);
    const final = untouched.find(canFitCheckpoint) ?? untouched[0];
    if (final) reserved.add(final.refId);
    if (phase.kind === "baseline" && !phaseDone) {
      needsFresh = true;
      focus = pendingBaseline;
    }
    const transferOptions = fresh.filter((item) => !reserved.has(item.refId) && item.refId !== focus?.refId);
    const practice = baselinePracticeFocus(evidence);
    const prefer = practice ?? anchors[0];
    if (prefer) transferOptions.sort((a, b) => Number(matches(prefer, b)) - Number(matches(prefer, a)));
    if (phase.kind === "transfer") {
      needsFresh = !phaseDone;
      if (needsFresh) focus = preferFitting(transferOptions);
    } else {
      const transfer = transferOptions.find((item) => item.lastRunStatus === null);
      if (transfer) reserved.add(transfer.refId);
    }
  }
  return { focus, reserved, needsFresh, hasComparison: matching.some((item) => item.lastRunStatus === null) };
}
