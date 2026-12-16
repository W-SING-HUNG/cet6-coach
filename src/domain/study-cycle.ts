import type { StudyCycle, StudyPreferences } from "./models";
import type { ISODate } from "./types";
import { studyAvailability, type StudyRestReason } from "./study-availability";
import { addDays, diffDays, isISODate } from "@/lib/date";

export const STUDY_CYCLE_DAYS = 28;
export const INTENSIVE_DAYS = 42;
export const MAX_INTENSIVE_DAYS = 84;
export interface IntensiveOptions {
  endOn: ISODate;
  minutes: number;
  /** 用户在创建时明确同意加时的整卷日，服务端重新核对预览。 */
  reservedMockDates?: ISODate[];
}
const CHECKPOINT_DAYS = 7;

const PHASES = [
  {
    kind: "baseline",
    label: "摸底与定重点",
    goal: "用没做过的题做一次限时摸底，记录正确率、用时和最需要先练的问题。",
  },
  {
    kind: "targeted",
    label: "集中练薄弱题型",
    goal: "把主要时间给一两个薄弱题型，做完核对错因，隔几天独立复做。",
  },
  {
    kind: "transfer",
    label: "换新题检验方法",
    goal: "换一份新材料，在限时内试同类题，观察正确率和用时是否稳定。",
  },
  {
    kind: "checkpoint",
    label: "限时复测",
    goal: "用没做过的题独立复测，对照摸底的正确率、用时和常见错误，确定下一轮重点。",
  },
] as const;

const INTENSIVE_PHASES = [
  { label: "整卷摸底", goal: "严格计时完成第一套真题。按听力、阅读、写作、翻译逐项复盘，先找最影响得分的两个问题。" },
  { label: "分项强化", goal: "听力精听与阅读定位每天轮练，写作和翻译交替限时输出。隔天合上答案重做错题。" },
  { label: "整卷检验", goal: "换一套完整真题，检查时间分配和薄弱项。根据结果调整练习重点，留下两套新卷。" },
  { label: "独立验收", goal: "用两套未做过的真题分日模考，至少间隔 3 天。复核写作和翻译，按最近两次表现决定开学后的强度。" },
] as const;

export type StudyCyclePhaseKind = (typeof PHASES)[number]["kind"];
export type StudyCycleState = "upcoming" | "active" | "ended";

export interface StudyCycleDay {
  date: ISODate;
  scheduledMinutes: number;
  availableMinutes: number;
  restReason: StudyRestReason | null;
  temporaryRest: boolean;
}

export interface StudyCyclePhase {
  number: number;
  kind: StudyCyclePhaseKind;
  label: string;
  goal: string;
  startOn: ISODate;
  endOn: ISODate;
  scheduledMinutes: number;
  availableMinutes: number;
  remainingMinutes: number;
}

export interface StudyCycleCalendar {
  intensiveMinutes: number | null;
  startOn: ISODate;
  endOn: ISODate;
  state: StudyCycleState;
  shortened: boolean;
  /** 本轮剩余的自然日数，包含今天。开始前等于本轮总天数。 */
  daysLeft: number;
  days: StudyCycleDay[];
  phases: StudyCyclePhase[];
  currentPhase: StudyCyclePhase | null;
  totalScheduledMinutes: number;
  totalAvailableMinutes: number;
  remainingMinutes: number;
}

/** 保存时冻结截止日；确认的考试日期只用来提前本轮截止日。 */
export function getStudyCycleEndDate(startOn: ISODate, examDate?: ISODate | null, intensive?: IntensiveOptions): ISODate | null {
  if (!isISODate(startOn)) return null;
  if (intensive && (!isISODate(intensive.endOn) || intensive.endOn < startOn ||
      diffDays(startOn, intensive.endOn) >= MAX_INTENSIVE_DAYS ||
      !Number.isInteger(intensive.minutes) || intensive.minutes < 60 || intensive.minutes > 300)) return null;
  const endOn = intensive?.endOn ?? addDays(startOn, STUDY_CYCLE_DAYS - 1);
  if (examDate != null) {
    if (!isISODate(examDate) || examDate <= startOn) return null;
    if (examDate <= endOn) return addDays(examDate, -1);
  }
  return isISODate(endOn) ? endOn : null;
}

/** 不把截止日或考试当天算进还能另行安排的天数。 */
export function examGapLabel(endOn: ISODate, examDate: ISODate | null): string | null {
  if (!examDate || examDate <= endOn) return null;
  const days = diffDays(endOn, examDate) - 1;
  return `考试日为 ${examDate}。` + (days > 0 ? `本轮结束后，考前还剩 ${days} 个完整自然日。` : "本轮排到考前一天。");
}

export function getPhaseLengths(duration: number, intensive = false): number[] {
  const max = intensive ? MAX_INTENSIVE_DAYS : STUDY_CYCLE_DAYS;
  if (!Number.isInteger(duration) || duration < 1 || duration > max) {
    throw new RangeError(`学习周期须在 1 至 ${max} 天之间。`);
  }
  if (intensive) {
    if (duration < 14) return [0, 0, 0, duration];
    const checkpoint = Math.min(14, Math.floor(duration / 3));
    const baseline = Math.min(7, Math.ceil(duration / 6));
    const transfer = Math.min(10, Math.floor(duration / 6));
    return [baseline, duration - baseline - transfer - checkpoint, transfer, checkpoint];
  }
  if (duration < CHECKPOINT_DAYS) return [0, 0, 0, duration];

  // 冲刺周期先给复测留时间，再分之前的三段；完整周期各为七天。
  const checkpoint = Math.min(CHECKPOINT_DAYS, Math.ceil(duration / 2));
  const preparation = duration - checkpoint;
  const first = Math.floor(preparation / 3);
  const firstTwo = Math.floor(preparation * 2 / 3);
  return [first, firstTwo - first, preparation - firstTwo, checkpoint];
}

function phaseLengths(duration: number, saved?: readonly number[] | null, intensive = false): readonly number[] {
  if (!saved) return getPhaseLengths(duration, intensive);
  if (saved.length !== PHASES.length || saved.some((length) => !Number.isInteger(length) || length < 0) ||
      saved.reduce((total, length) => total + length, 0) !== duration) {
    throw new RangeError("阶段天数与学习周期不一致。");
  }
  return saved;
}

/** 提前考期只重排尚未学习的日期。多次改期也不能把以前的训练算作复测。 */
export function shortenCyclePhases(
  cycle: Pick<StudyCycle, "startOn" | "endOn" | "phaseLengths" | "intensiveMinutes">,
  endOn: ISODate,
  rescheduleFrom: ISODate,
): number[] {
  const duration = diffDays(cycle.startOn, endOn) + 1;
  const previousDuration = diffDays(cycle.startOn, cycle.endOn) + 1;
  const intensive = Boolean(cycle.intensiveMinutes);
  if (duration < 1 || duration > previousDuration || previousDuration > (intensive ? MAX_INTENSIVE_DAYS : STUDY_CYCLE_DAYS)) {
    throw new RangeError("新的截止日期须在本轮计划内。");
  }
  const previous = phaseLengths(previousDuration, cycle.phaseLengths, intensive);
  const proposed = getPhaseLengths(duration, intensive);
  const frozenDays = Math.max(0, Math.min(duration, diffDays(cycle.startOn, rescheduleFrom)));
  // 每个分界点最多提前到第一天尚未开始的日期，已过去的分界点保持原位。
  let originalBoundary = 0;
  let proposedBoundary = 0;
  let lastBoundary = 0;
  return previous.map((length, i) => {
    originalBoundary += length;
    proposedBoundary += proposed[i];
    const boundary = Math.min(originalBoundary, Math.max(frozenDays, proposedBoundary));
    const days = boundary - lastBoundary;
    lastBoundary = boundary;
    return days;
  });
}

export function cycleAvailability(date: ISODate, preferences: StudyPreferences, intensiveMinutes?: number | null) {
  const base = studyAvailability(date, preferences);
  if (!intensiveMinutes || base.restReason) return base;
  // 除夕留给团聚，初一继续沿用全局保护。除夕可以自行选择少量练习。
  if (studyAvailability(addDays(date, 1), preferences).restReason === "lunar-new-year") {
    return { minutes: 0, restReason: "scheduled-rest" as const };
  }
  return { minutes: intensiveMinutes, restReason: null };
}

export function buildStudyCycleCalendar(input: {
  startOn: ISODate;
  endOn: ISODate;
  today: ISODate;
  preferences: StudyPreferences;
  overrides?: ReadonlyMap<ISODate, number>;
  phaseLengths?: readonly number[] | null;
  intensiveMinutes?: number | null;
}): StudyCycleCalendar {
  const { startOn, endOn, today, preferences, overrides } = input;
  if (![startOn, endOn, today].every(isISODate)) throw new RangeError("学习周期日期无效。");

  const duration = diffDays(startOn, endOn) + 1;
  const intensive = Boolean(input.intensiveMinutes);
  const limit = intensive ? MAX_INTENSIVE_DAYS : STUDY_CYCLE_DAYS;
  if (duration < 1 || duration > limit) throw new RangeError(`学习周期须在 1 至 ${limit} 天之间。`);

  const days = Array.from({ length: duration }, (_, index): StudyCycleDay => {
    const date = addDays(startOn, index);
    const { minutes: scheduledMinutes, restReason } = cycleAvailability(date, preferences, input.intensiveMinutes);
    const availableMinutes = restReason === "lunar-new-year"
      ? 0
      : overrides?.get(date) ?? scheduledMinutes;
    return {
      date,
      scheduledMinutes,
      availableMinutes,
      restReason: availableMinutes === 0 ? restReason : null,
      temporaryRest: scheduledMinutes > 0 && availableMinutes === 0,
    };
  });

  const phases: StudyCyclePhase[] = [];
  let offset = 0;
  for (const [index, length] of phaseLengths(duration, input.phaseLengths, intensive).entries()) {
    if (length === 0) continue;
    const phaseDays = days.slice(offset, offset + length);
    offset += length;
    phases.push({
      ...PHASES[index],
      ...(intensive ? INTENSIVE_PHASES[index] : {}),
      number: phases.length + 1,
      startOn: phaseDays[0].date,
      endOn: phaseDays[phaseDays.length - 1].date,
      scheduledMinutes: phaseDays.reduce((total, day) => total + day.scheduledMinutes, 0),
      availableMinutes: phaseDays.reduce((total, day) => total + day.availableMinutes, 0),
      remainingMinutes: phaseDays.reduce((total, day) => total + (day.date >= today ? day.availableMinutes : 0), 0),
    });
  }

  const state = today < startOn ? "upcoming" : today > endOn ? "ended" : "active";
  return {
    intensiveMinutes: input.intensiveMinutes ?? null,
    startOn,
    endOn,
    state,
    shortened: !intensive && duration < STUDY_CYCLE_DAYS,
    daysLeft: Math.max(0, Math.min(duration, diffDays(today, endOn) + 1)),
    days,
    phases,
    currentPhase: phases.find((phase) => phase.startOn <= today && today <= phase.endOn) ?? null,
    totalScheduledMinutes: phases.reduce((total, phase) => total + phase.scheduledMinutes, 0),
    totalAvailableMinutes: phases.reduce((total, phase) => total + phase.availableMinutes, 0),
    remainingMinutes: phases.reduce((total, phase) => total + phase.remainingMinutes, 0),
  };
}
