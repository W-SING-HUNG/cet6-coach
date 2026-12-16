import { addDays } from "@/lib/date";

export const TRACK_LABELS = {
  reading: "阅读", vocabulary: "词汇", grammar: "长难句", listening: "听力策略",
  writing: "写作", translation: "翻译",
} as const;
export type CoachTrack = keyof typeof TRACK_LABELS;
export interface CoachQuestion {
  stem: string;
  cue: string;
  prompt: string;
  options: [string, string, string];
  correct: 0 | 1 | 2;
  feedback: [string, string, string];
}

export interface CoachLesson {
  id: string;
  track: CoachTrack;
  title: string;
  tip: string;
  example: string;
  walkthrough: string;
  questions: CoachQuestion[];
}

/** 每课只需一个定长快照。answered 同时作为提交版本，避免旧标签页多算一题。 */
export interface CoachState {
  lessonId: string;
  answered: number;
  correct: number;
  firstChoice: number;
  lastChoice: number;
  lastOn: string;
  roundHits: number;
  streak: number;
  dueOn: string | null;
}

export type CoachPhase = "new" | "open" | "due" | "waiting" | "passed";
export function coachPhase(state: CoachState | undefined, today: string): CoachPhase {
  if (!state) return "new";
  if (state.answered % 2) return "open";
  if (!state.dueOn) return "passed";
  return state.dueOn <= today ? "due" : "waiting";
}

// 做完六题后轮换旧题的选项位置。反馈始终与原选项一一对应。
export function exercise(lesson: CoachLesson, index: number) {
  const q = lesson.questions[index % lesson.questions.length];
  // 复练逐题决定起始位置。同一题刷新顺序不变，且每次重练继续轮换。
  const position = index % lesson.questions.length;
  let seed = 0;
  if (position >= 2) {
    for (const char of lesson.id + "/" + position) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
  }
  const offset = (seed + Math.floor(index / lesson.questions.length)) % 3;
  const order = [offset, (offset + 1) % 3, (offset + 2) % 3];
  return {
    stem: q.stem, cue: q.cue, prompt: q.prompt, options: order.map((i) => q.options[i]),
    correct: order.indexOf(q.correct), feedback: order.map((i) => q.feedback[i]),
  };
}

/** 首轮只教学。之后每轮隔日两题均独立答对才累计，连续两轮后结束。 */
export function advanceCoach(
  lesson: CoachLesson, state: CoachState | undefined, today: string, choice: number,
): CoachState {
  const answered = (state?.answered ?? 0) + 1;
  const question = exercise(lesson, answered - 1);
  const hit = Number(choice === question.correct);
  const finished = answered % 2 === 0;
  const roundHits = (finished ? state?.roundHits ?? 0 : 0) + hit;
  const previous = state?.streak ?? 0;
  const streak = !finished ? previous : answered > 2 && roundHits === 2 ? previous + 1 : 0;
  return {
    lessonId: lesson.id, answered, firstChoice: finished && state ? state.lastChoice : choice, lastChoice: choice, lastOn: today, roundHits, streak,
    correct: (state?.correct ?? 0) + hit,
    dueOn: finished && streak < 2 ? addDays(today, streak ? 3 : 1) : null,
  };
}

export const readingMethods = {
  "reading.banked_cloze": { id: "reading-cloze", name: "先判词性再看搭配" },
  "reading.matching": { id: "reading-paraphrase", name: "识别同义改写" },
  "reading.careful_reading": { id: "reading-scope", name: "排除偷换范围的干扰项" },
} as const;
