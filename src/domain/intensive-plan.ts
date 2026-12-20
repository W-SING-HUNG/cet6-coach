import { addDays, diffDays } from "@/lib/date";
import type { FullMockResult, StudyTask } from "./models";
import { WRITTEN_EXAM_DURATION_MINUTES } from "./paper";
import { isAwaitingReview, isMockCandidate, mockLimitations, MOCK_STANDARD } from "./full-mock";
import type { PlannedTask } from "./planner";
import type { StudyCycleCalendar, StudyCyclePhaseKind } from "./study-cycle";
import { SKILLS, type Skill } from "./types";
import { mockGuidance } from "./mock-guidance";
import { continuationTask, drillSplit, type DrillContext } from "./drill-work";
export { mockFocus } from "./mock-guidance";
export { isTimedMock } from "./full-mock";

export interface MockSlot {
  label: string;
  phase: StudyCyclePhaseKind;
  date: string | null;
  recorded: boolean;
  awaitingReview?: boolean;
  practiceFirst?: boolean;
  retry?: boolean;
}

function spaced(first: string, second: string) {
  return diffDays(first, second) >= MOCK_STANDARD.gapDays;
}

/** 按日期升序选取。首选日休息就顺延，只有顺延会挤掉下一场时才提前。 */
function chooseFinals(free: string[], needed: number, endOn: string): string[] {
  if (!needed || !free.length) return [];
  const planned: string[] = [];
  let dates = free;
  for (let remaining = needed; remaining > 0 && dates.length; remaining--) {
    const preferred = addDays(endOn, remaining === 2 ? -11 : -4);
    const last = dates[dates.length - 1];
    const withRoom = remaining === 2 ? dates.filter((date) => spaced(date, last)) : [];
    const choices = withRoom.length ? withRoom : dates;
    const next = choices.find((date) => date >= preferred) ?? choices[choices.length - 1];
    planned.push(next);
    dates = dates.filter((date) => spaced(next, date));
  }
  return planned;
}

/** 先保住能排下的独立验收，再安排摸底、阶段检验。已做过的卷无论分数都要留出复盘间隔。 */
export function mockSchedule(
  calendar: StudyCycleCalendar, today: string, results: FullMockResult[], todayOccupied = 0, targetScore?: number,
): MockSlot[] {
  const slots: MockSlot[] = [];
  const records = results.filter((row) => row.date >= calendar.startOn && row.date <= calendar.endOn && row.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const latest = records.at(-1);
  const free = calendar.days.filter((day) => day.date >= today && (!latest || spaced(latest.date, day.date)) &&
    day.availableMinutes - (day.date === today ? todayOccupied : 0) >= WRITTEN_EXAM_DURATION_MINUTES)
    .map((day) => day.date);

  const final = calendar.phases.find((phase) => phase.kind === "checkpoint");
  const windowStart = addDays(calendar.endOn, 1 - MOCK_STANDARD.windowDays);
  const inWindow = (date: string) => Boolean(final && date >= final.startOn && date >= windowStart);
  const finalRecords = records.filter((row) => inWindow(row.date));
  // 只考察最近两份。待批卷先占位，若实际未通过，再从失手之后重新累计。
  const candidates: FullMockResult[] = [];
  const recent = finalRecords.at(-1);
  const prior = finalRecords.at(-2);
  if (recent && isMockCandidate(recent, records, targetScore)) {
    if (prior && prior.cycleId === recent.cycleId && spaced(prior.date, recent.date) &&
        isMockCandidate(prior, records, targetScore)) {
      candidates.push(prior);
    }
    candidates.push(recent);
  }
  // 验收期已用两套独立卷确认同一项有较大缺口，先换练法，保留手动补录入口。
  const guidance = mockGuidance(finalRecords, today, targetScore);
  const practiceFirst = guidance.focus && guidance.kind === "repeated" && prior && recent &&
    guidance.strategies?.[guidance.focus]?.level === "rebuild" &&
    recent[guidance.focus] <= prior[guidance.focus];
  const needed = practiceFirst ? 0 : 2 - candidates.length;
  const availableFinals = free.filter(inWindow);
  const finalsAfter = (date?: string) => chooseFinals(
    date ? availableFinals.filter((day) => spaced(date, day)) : availableFinals, needed, calendar.endOn,
  );
  let finals = finalsAfter();
  let previous: string | undefined;
  for (const phase of calendar.phases) {
    if (phase.kind !== "baseline" && phase.kind !== "transfer") continue;
    const attempts = records.filter((row) => row.date >= phase.startOn && row.date <= phase.endOn);
    const recorded = attempts.findLast((attempt) => !mockLimitations(attempt, records).length);
    const label = phase.kind === "baseline" ? "摸底" : "整卷检验";
    if (recorded) {
      slots.push({ label, phase: phase.kind, date: recorded.date, recorded: true });
      continue;
    }
    // 本阶段最早的可用日最不挤占后续时间。如果这天都放不下，后面也放不下。
    const first = free.find((day) => day >= phase.startOn && day <= phase.endOn && (!previous || spaced(previous, day)));
    const after = finalsAfter(first);
    const date = first && after.length === finals.length ? first : null;
    if (date) {
      previous = date;
      finals = after;
    }
    slots.push({ label: attempts.length ? label + "补测" : label, retry: attempts.length > 0, phase: phase.kind, date, recorded: false });
  }
  if (final) {
    const retry = finalRecords.length > candidates.length && needed > 0;
    for (const [i, label] of ["验收一", "验收二"].entries()) {
      const record = candidates[i];
      slots.push({
        label: !record && retry && !practiceFirst ? label + "（补测）" : label, retry: !record && retry && !practiceFirst, phase: final.kind,
        ...(practiceFirst ? { practiceFirst: true } : {}),
        date: record?.date ?? finals[i - candidates.length] ?? null, recorded: Boolean(record),
        ...(record && isAwaitingReview(record, records, targetScore) ? { awaitingReview: true } : {}),
      });
    }
  }
  return slots;
}

export const RESERVED_MOCK_MINUTES = 150;

/** 仅生成新计划的备选日期。今天、休息日和单独改过时长的日期都不自动加时。 */
export function suggestMockDates(calendar: StudyCycleCalendar, today: string): string[] {
  if (!calendar.intensiveMinutes || calendar.intensiveMinutes >= WRITTEN_EXAM_DURATION_MINUTES) return [];
  const eligible = new Set(calendar.days.filter((day) => day.date > today && day.scheduledMinutes > 0 &&
    day.availableMinutes === day.scheduledMinutes && day.availableMinutes < WRITTEN_EXAM_DURATION_MINUTES)
    .map((day) => day.date));
  const days = calendar.days.map((day) => eligible.has(day.date)
    ? { ...day, availableMinutes: RESERVED_MOCK_MINUTES } : day);
  return mockSchedule({ ...calendar, days }, today, []).flatMap(
    (slot) => slot.date && eligible.has(slot.date) ? [slot.date] : [],
  );
}

const listening = [
  "长对话。首遍按考试速度连续听，先记选择。核对后精听漏掉的转折和人物态度，关掉原文再复述。",
  "听力篇章。第一遍只记主题、因果和数字。错题回到原音，逐句听写关键句，最后脱稿复述。",
  "讲座或讲话。先画出观点和例子的关系。核对后找出提示词，跟读错听句，再整段听一次。",
];
const reading = [
  "仔细阅读。先限时做题，再给每个选项找原文依据，标出偷换主语、范围或因果的干扰项。",
  "长篇阅读。先圈题干定位词，限时匹配段落，再写下原文与题干的同义替换。",
  "选词填空与仔细阅读。先根据句法判断词性，再核对搭配。用剩余时间练一篇仔细阅读，写出错题证据。",
];
const writingChecks = [
  "审题。逐条对照题目要求，给回应每项要求的句子画线，改写偏题处。",
  "论证。给正文标出观点、例子和解释。补上例子支持观点的关键一步。",
  "衔接。只读每段首句，检查论证顺序，再找出指代不清的代词并改写。",
  "回应异议。写出一条合理反对意见，给自己的主张加上适用条件或回应理由。",
  "措辞。圈出所有绝对化判断，按论据调整语气，再复查主谓一致和拼写。",
];
const translationChecks = [
  "信息核对。对照原文逐项勾出人物、数字、单位和范围，再补译遗漏部分。",
  "时间线。标出已经完成、仍在持续和将发生的动作，核对时态和时间状语。",
  "长句。圈出主语和谓语。拆分过长的句子，再核对每个动作由谁发出。",
  "逻辑。画出因果、转折和并列关系，检查译文是否保留了方向和主次。",
  "文化表达。挑一个文化词，先写具体含义，再试着用简洁的英文解释给陌生读者。",
];
type Drill = Skill | "recall" | "correction" | "mock";

export function intensiveTasks(input: {
  calendar: StudyCycleCalendar;
  today: string;
  results: FullMockResult[];
  budget: number;
  targetScore?: number;
  recallDue?: boolean;
  recallCount?: number;
  context?: DrillContext;
  done: StudyTask[];
  reviews: PlannedTask[];
  readingTask: PlannedTask | null;
  mock: MockSlot | undefined;
}): PlannedTask[] {
  const { calendar, today, results, done, mock, readingTask } = input;
  const tasks: PlannedTask[] = [];
  const phase = calendar.currentPhase;
  if (!phase || input.budget < 5) return tasks;
  const index = calendar.days.filter((day) => day.date < today && day.availableMinutes > 0).length;
  const guidance = mockGuidance(results, today, input.targetScore);
  const focus = guidance.focus;
  const priority = focus ?? guidance.review;
  const recordedToday = results.some((row) => row.date === today);
  const output: Skill = index % 2 ? "writing" : "translation";
  const completed = new Set(done.map((task) => task.contentRef?.contentType === "guided_drill"
    ? task.contentRef.contentId : task.kind === "review" ? "review" : task.skill));
  let left = input.budget;
  function add(id: Drill, skill: Skill, title: string, minutes: number, rationale: string) {
    if (completed.has(id) || minutes < 5 || minutes > left) return;
    tasks.push({
      kind: "guided_drill", skill, title, rationale, estimatedMinutes: minutes, priority: "core",
      contentRef: { contentType: "guided_drill", contentId: id },
    });
    left -= minutes;
    completed.add(id);
  }
  const mockToday = Boolean(mock) || recordedToday || completed.has("mock");
  if (mockToday && !recordedToday && !completed.has("mock")) {
    add("mock", "reading", `${mock?.label} · 全套真题限时模考`, WRITTEN_EXAM_DURATION_MINUTES,
      "用未看过的完整六级真题和配套录音。写作 30、听力 30、阅读 40、翻译 30 分钟，独立作答，不暂停、不查词。结束后按答案记录结果。");
  }
  if (input.recallDue && left >= 5) {
    const normal = left >= 90 ? 15 : left >= 45 ? 10 : 5;
    const minutes = input.recallCount && input.recallCount > 6 && left >= 90 ? Math.min(30, Math.ceil(input.recallCount / 2) * 5) : normal;
    add("recall", "reading", "闭卷回忆与错词复现", minutes,
      "先不看答案，按提示回忆自己错在哪里。展开笔记核对，勾选复做过的条目，没来得及练的会继续保留。");
  }
  if (!completed.has("review")) {
    for (const review of input.reviews) {
      if (review.estimatedMinutes > left) continue;
      tasks.push(review);
      left -= review.estimatedMinutes;
      completed.add("review");
    }
  }
  if (mockToday) {
    add("correction", focus ?? "reading", "整卷复盘与订正", Math.min(left, 50),
      "先按答案核对听力和阅读，写下失分最多的两个原因。作文和译文请老师或可靠批改者逐项核对，收到反馈后在阶段计划里更新记录。");
    return tasks;
  }
  const dayMinutes = calendar.days.find((day) => day.date === today)?.availableMinutes ?? input.budget;
  function train(skill: Skill, minutes: number) {
    if (completed.has(skill)) return;
    const resume = input.context?.resume[skill];
    if (resume) {
      const task = continuationTask(skill, resume, minutes);
      tasks.push(task);
      left -= task.estimatedMinutes;
      completed.add(skill);
      return;
    }
    if (skill === "reading" && readingTask && readingTask.estimatedMinutes <= minutes) {
      tasks.push(readingTask);
      left -= readingTask.estimatedMinutes;
      completed.add(skill);
      return;
    }
    const usable = drillSplit(minutes).practice;
    const short = usable < (skill === "reading" || skill === "listening" ? 20 : 30);
    const prompt = {
      listening: short ? "选一小段录音，先盲听并作答。核对原文后重听关键句，合上原文复述。"
        : listening[index % listening.length],
      reading: short ? "选一到三道阅读题，先独立作答。标出原文依据，再说出一个干扰项错在哪里。"
        : reading[index % reading.length],
      writing: short ? usable >= 15 ? "审题、列出两条理由，独立写一个主体段。检查证据是否具体，再改写一句。"
        : "选一道作文题，写出一句主张和一个具体例子。检查例子能否支持主张，再改写不清楚的句子。"
        : "用一道新题，30 分钟独立写 150–200 词。重点检查" + writingChecks[index % writingChecks.length],
      translation: short ? usable >= 15 ? "选同一段里的两到三句，独立翻译。核对漏译、时态与句间衔接，重译最难的一句。"
        : "挑一个中文长句，拆出主干和修饰语。独立译成英文，再核对漏译和搭配。"
        : "选一段未做过的汉译英，30 分钟独立完成。重点练习" + translationChecks[index % translationChecks.length],
    }[skill];
    const title = { listening: "听力 · 首听与精听", reading: "阅读 · 限时与定位", writing: "写作 · 独立输出", translation: "翻译 · 限时汉译英" }[skill];
    const strategy = skill === "listening" || skill === "reading" ? guidance.strategies?.[skill] : null;
    const reason = skill === priority ? guidance.reason : "";
    const plan = strategy ? strategy.change + strategy.method : prompt;
    const slower = input.context?.extra[skill];
    const pace = slower ? "最近几次这项常用时较长，先保证核对时间，做不完可以续练。" : "";
    add(skill, skill, title, minutes, reason + pace + (short ? "今天只练一小段。" : "") + plan);
  }
  if (left >= 90) add("recall", "reading", "闭卷回忆与错词复现", 15,
    "用自己的错题本遮住答案复做。暂时没有错题时，选 5 个最近学过的表达，不看例句造句，最后核对用法。");

  // 只够一项时轮练四科。能练两项时优先补弱，另一项在其余三科中轮换。
  const primary: Skill = index % 2 ? "listening" : "reading";
  const skills: Skill[] = left >= 120
    ? [priority ?? primary, "listening", "reading", output]
    : [priority ?? primary, output, primary, "listening", "reading"];
  const rotation: Skill[] = ["listening", "writing", "reading", "translation"];
  if (left < 20) {
    skills.unshift(rotation[index % rotation.length]);
  } else if (left < 35 && priority && !completed.has(priority)) {
    const other = rotation.filter((skill) => skill !== priority);
    skills.unshift(priority, other[index % other.length]);
  }
  if (dayMinutes >= 210) skills.push(output === "writing" ? "translation" : "writing");
  // 先处理最早的停点，同日优先订正。每天只提升一个科目的顺序，保留轮换机会。
  const unfinished = SKILLS.filter(skill => input.context?.resume[skill] && !completed.has(skill))
    .sort((a, b) => {
      const first = input.context!.resume[a]!;
      const second = input.context!.resume[b]!;
      return first.date.localeCompare(second.date) || Number(second.stage === "review") - Number(first.stage === "review");
    });
  if (unfinished[0]) skills.unshift(unfinished[0]);
  const count = left >= 120 ? 4 : left >= 35 ? 3 : left >= 20 ? 2 : 1;
  const pending = [...new Set(skills)].filter((skill) => !completed.has(skill)).slice(0, count);
  // 用扣除已练和复习后的余额分配。下一项至少留 10 分钟，够用时再给订正留 5 分钟。
  const reserve = pending.length > 1 && !completed.has("correction") && left >= 10 * pending.length + 5 ? 5 : 0;
  for (const [i, skill] of pending.entries()) {
    const remaining = pending.length - i;
    const share = Math.ceil((left - reserve) / remaining / 5) * 5;
    const limit = left - reserve - 10 * (remaining - 1);
    const inputSkill = skill === "listening" || skill === "reading";
    const minutes = inputSkill ? (dayMinutes >= 150 ? 45 : dayMinutes >= 105 ? 30 : 20)
      : dayMinutes >= 105 ? 40 : 20;
    const strategy = inputSkill ? guidance.strategies?.[skill] : null;
    const need = strategy?.level === "rebuild" ? 20 : strategy?.level === "bridge" ? 15 : strategy?.repeat ? 10 : 5;
    // 留出其他科目的时间。小预算也用分档练法，不把缺口换算成需加班的时间。
    const extra = strategy ? Math.min(need, dayMinutes >= 180 ? 20 : dayMinutes >= 105 ? 10 : 5) : 0;
    const pace = input.context?.extra[skill] ?? 0;
    // 有余量才练整篇写译，30 分钟输出之外另留 10 分钟复盘。
    const slot = !inputSkill && share >= 35 && limit >= 40 ? 40 : share;
    train(skill, Math.min(limit, Math.min(slot, minutes) + extra + pace));
  }
  add("correction", focus ?? output, "订正与隔天复做准备", Math.min(left, 55),
    (focus ? "对照本次新题与上次的同类错题，检查失误有没有重复。" : "") +
    "找出一到三处失误，写明错在哪里、正确依据和下次改法。把最难的一题留到明天遮住答案重做。");
  return tasks;
}
