import { SKILL_LABELS, SKILLS, type Skill } from "./types";
import type { PlannedTask } from "./planner";
import type { PaperPractice } from "./paper-practice";

export type Bookmark = { video: string; seconds: number; watched: boolean };
export type ListeningCue = { set: number; seconds: number; ended: boolean };
export type ResumePoint = {
  stage: "practice" | "review";
  position: string;
  reflection?: string;
  nextStep?: string;
  /** 截至这个停点的累计用时，仅用于展示，不计入下一段。 */
  recordedMinutes?: number;
};
export type Continuation = ResumePoint & { paper?: PaperPractice };

/** 旧的停点可能没有累计值，缺一段就只报本次用时。 */
export function recordedDrillMinutes(previous: Continuation | undefined, current: number) {
  const before = previous ? previous.recordedMinutes : 0;
  if (before === undefined || !Number.isSafeInteger(before) || before < 0 || (previous && before === 0)) return undefined;
  const total = before + current;
  return current > 0 && Number.isSafeInteger(total) ? total : undefined;
}

export type DrillHistory = {
  contentId: string;
  date: string;
  plannedMinutes?: number;
  elapsedMinutes?: number;
  resume?: ResumePoint;
  bookmark?: Bookmark;
  audio?: ListeningCue;
  paperPractice?: PaperPractice;
};

export interface DrillContext {
  resume: Partial<Record<Skill, Continuation & { date: string }>>;
  extra: Partial<Record<Skill, number>>;
}

export function drillSkill(id?: string): Skill | undefined {
  return SKILLS.find(skill => skill === id);
}

/** 同一天与跨天的续练使用同一套规则，复盘不要求再做一整组。 */
export function continuationTask(skill: Skill, resume: Continuation, minutes: number): PlannedTask {
  const { stage, position, paper, reflection, nextStep, recordedMinutes } = resume;
  const review = stage === "review";
  return {
    kind: "guided_drill", skill, priority: "core",
    title: SKILL_LABELS[skill] + (review ? " · 接着复盘" : " · 继续上次练习"),
    estimatedMinutes: review ? Math.min(minutes, 15) : minutes,
    rationale: `上次停在「${position}」。` + (review
      ? "先复述当时的思路，再核对依据并独立改一遍。今天这项只做订正。"
      : "从这里继续，不必重做前面的题。留出最后几分钟核对答案。"),
    contentRef: { contentType: "guided_drill", contentId: skill,
      continuation: { stage, position, paper, reflection, nextStep, recordedMinutes } },
  };
}

/** 只看本轮同科已收尾的学习段。最近五次取中位数，单次中断不改变后续任务。 */
export function drillContext(history: DrillHistory[]): DrillContext {
  const resume: DrillContext["resume"] = {};
  const extra: DrillContext["extra"] = {};
  for (const skill of SKILLS) {
    const rows = history.filter(row => row.contentId === skill);
    const last = rows.at(-1);
    if (last?.resume) resume[skill] = { ...last.resume, date: last.date, paper: last.paperPractice };
    const times = rows.flatMap(row => !row.resume && row.plannedMinutes && row.plannedMinutes >= 10 &&
      row.elapsedMinutes && row.elapsedMinutes > 0 ? [row.elapsedMinutes - row.plannedMinutes] : [])
      .slice(-5).sort((a, b) => a - b);
    if (times.length < 3) continue;
    const offset = times[Math.floor((times.length - 1) / 2)];
    if (offset >= 5) extra[skill] = Math.min(10, Math.floor(offset / 5) * 5);
  }
  return { resume, extra };
}

/** 复盘已包含在本项总时长内。长段留出短休，整卷不使用这个分配。 */
export function drillSplit(total: number, reviewOnly = false) {
  if (reviewOnly) return { practice: 0, rest: 0, review: total };
  const rest = total >= 50 ? 5 : 0;
  const review = total < 10 ? 1 : total < 15 ? 3 : total < 25 ? 5 : total < 35 ? 8 :
    total < 50 ? 10 : 15;
  return { practice: total - review - rest, rest, review };
}

export function splitLabel(minutes: number, reviewOnly = false) {
  const { practice, review, rest } = drillSplit(minutes, reviewOnly);
  if (reviewOnly) return `复盘 ${review} 分钟 · 不开新题`;
  return [`练习 ${practice} 分钟`, rest && `休息 ${rest} 分钟`, `复盘 ${review} 分钟`].filter(Boolean).join(" · ");
}
