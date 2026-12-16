import { z } from "zod";
import {
  assessMocks, cleanMockPaper, isAwaitingReview, MOCK_STANDARD, mockPaperIdentity,
} from "@/domain/full-mock";
import { mockGuidance } from "@/domain/mock-guidance";
import type { FullMockResult, MaintenanceLog, MaintenancePreferences, StudyPreferences } from "@/domain/models";
import { WRITTEN_EXAM_DURATION_MINUTES } from "@/domain/paper";
import { studyAvailability } from "@/domain/study-availability";
import { buildStudyCycleCalendar } from "@/domain/study-cycle";
import { addDays, diffDays, isISODate } from "@/lib/date";
import type { Repositories } from "@/repositories/ports";
import { getReviewLibrary, recallHold, summarizeRecallNotes } from "./drill-reminders";
import { mockInput } from "./full-mock";
import { paperSeenInDrills } from "./paper-practice";

const mockMinutes = WRITTEN_EXAM_DURATION_MINUTES;
const preferenceSchema = z.object({
  paused: z.boolean(),
  minutes: z.number().int().min(5).max(90).nullable(),
  days: z.number().int().min(1).max(5).nullable(),
  mockDate: z.string().refine(isISODate).nullable().optional(),
});
const defaults: MaintenancePreferences = { paused: false, minutes: null, days: null, mockDate: null };

interface Slot {
  date: string;
  kind: string;
  title: string;
  minutes: number;
  instructions: string;
}

const practices = {
  listening: ["听力 · 听辨转折", "选一段新录音，原速听一遍并作答。重听错句，核对转折后的真实态度，再脱稿复述。"],
  reading: ["阅读 · 证据定位", "限时做一组新题。为每个选项找原文证据，圈出改变主语、范围或因果的词。"],
  writing: ["写作 · 论点与例证", "用一道新题写论点、理由和具体例子。按时间写一段或一篇，再核对例子是否贴合论点。"],
  translation: ["翻译 · 还原信息", "取一段未译过的中文，先拆主干再翻译。对照参考译文核对数字、时态和逻辑，合上答案重译。"],
  mock: ["复测 · 独立完成新卷", "自备新卷和原版音频。写作 30、听力 30、阅读 40、翻译 30 分钟，连续完成后核对答案并登记。"],
} as const;

type Practice = keyof typeof practices;
const rotation: Practice[] = ["listening", "writing", "reading", "translation"];

/** 以结束次日为第一周起点。每周分散排课，跳过休息日，错过的练习不在次日叠加。 */
function schedule(input: {
  today: string;
  startOn: string;
  examDate: string | null;
  preferences: StudyPreferences;
  logs: MaintenanceLog[];
  days: number;
  minutes: number;
  mockDate: string | null;
  mockDue: string | null;
  focus: "listening" | "reading" | null;
  method?: string;
  due: number;
}) {
  const { today, startOn, examDate, preferences, logs, days, minutes, mockDate, mockDue, focus, due } = input;
  const slots: Slot[] = [];
  const offset = diffDays(startOn, today) % 7;
  const firstWeek = addDays(today, -offset);
  const through = addDays(today, 13);
  let index = logs.filter(entry => entry.kind !== "rest" && entry.kind !== "mock").length;
  const used = new Set(logs.map(entry => entry.date));
  const available = Array.from({ length: 14 }, (_, i) => addDays(today, i))
    .filter(date => (!examDate || date < examDate) && !used.has(date))
    .map(date => ({ date, budget: studyAvailability(date, preferences).minutes }))
    .filter(({ budget }) => budget >= 5);
  // 临时预约代表用户确认当天另有 130 分钟。不得借此覆盖已标明的休息日。
  const paper = mockDate ? available.find(day => day.date === mockDate) :
    mockDue ? available.find(day => day.date >= mockDue && day.budget >= mockMinutes) : null;
  for (let week = firstWeek; week <= through; week = addDays(week, 7)) {
    const next = addDays(week, 7);
    const done = logs.filter(log => log.kind !== "rest" && log.date >= week && log.date < next).length;
    const dates = available.filter(day => day.date >= week && day.date < next);
    const selected = new Set<string>();
    if (paper && paper.date >= week && paper.date < next) selected.add(paper.date);
    for (let n = 0; n < days && done + selected.size < days; n++) {
      const from = addDays(week, Math.floor(n * 7 / days));
      const until = addDays(week, Math.floor((n + 1) * 7 / days));
      if (logs.some(log => log.kind !== "rest" && log.date >= from && log.date < until) ||
          (paper && paper.date >= from && paper.date < until)) continue;
      const day = dates.find(day => day.date >= from && day.date < until);
      if (day) selected.add(day.date);
    }
    for (const { date, budget } of dates) {
      if (!selected.has(date)) continue;
      const mock = paper?.date === date;
      const kind = mock ? "mock" : focus && index % 3 === 0 ? focus : rotation[index % rotation.length];
      const [title, prompt] = practices[kind];
      const warmup = !mock && date === today && due ? "先在复习页闭卷核对到期笔记，余下时间做专项。" : "";
      slots.push({ date, kind, title, minutes: mock ? mockMinutes : Math.min(minutes, budget), instructions: warmup + (kind === focus && input.method ? input.method : prompt) });
      if (!mock) index++;
    }
  }
  return slots;
}

export function getMaintenanceView(repos: Repositories, profileId: string, today: string) {
  const cycle = repos.studyCycles.getLatest(profileId);
  if (!cycle?.intensiveMinutes || cycle.endOn < cycle.startOn || today <= cycle.endOn || !isISODate(today)) return null;
  const profile = repos.learner.getProfile();
  if (profile?.id !== profileId) return null;
  const goal = repos.learner.getGoal(profileId);
  const examDate = profile.preferences.examCountdownPaused ? null : goal?.examDate ?? null;
  const startOn = addDays(cycle.endOn, 1);
  const preferences = repos.studyCycles.getMaintenance(profileId, cycle.id) ?? defaults;
  const logs = repos.studyCycles.listMaintenanceLogs(profileId, cycle.id)
    .filter(log => log.date >= startOn && log.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const calendar = buildStudyCycleCalendar({ ...cycle, today, preferences: profile.preferences });
  const checkpoint = calendar.phases.find(phase => phase.kind === "checkpoint");
  const winter = repos.studyCycles.listMocks(profileId).filter(row => row.cycleId === cycle.id && row.date <= cycle.endOn);
  const results = [...winter, ...logs.flatMap(log => log.mock ? [log.mock] : [])];
  const latest = results.at(-1);
  // 维持期新卷另存。寒假验收只读取原轮的记录，不因开学补测改变历史结论。
  const anchor = latest && latest.date > cycle.endOn ? latest.date : cycle.endOn;
  const assessment = assessMocks(results, anchor, checkpoint?.startOn ?? startOn, goal?.targetScore, today);
  const library = getReviewLibrary(repos, profileId, today);
  const summary = summarizeRecallNotes(library, today);
  const hold = recallHold(summary);
  const canReduce = assessment.canReduce && !hold;
  const guidance = mockGuidance(results, today, goal?.targetScore);
  const waiting = results.slice(-2).filter(row => assessment.checks.some(check => check.date === row.date) &&
    isAwaitingReview(row, results, goal?.targetScore));
  const paused = preferences.paused;
  const ended = !!examDate && today >= examDate;
  const days = preferences.days ?? (canReduce ? 2 : 3);
  const minutes = preferences.minutes ?? (canReduce ? 30 : 45);

  const earliest = latest ? addDays(latest.date, MOCK_STANDARD.gapDays) : today;
  const finalPrep = examDate && (!latest || diffDays(latest.date, examDate) > 14) ? addDays(examDate, -14) : null;
  let dueOn = assessment.reviewOn ?? addDays(latest && latest.date >= startOn ? latest.date : cycle.endOn, 14);
  if (latest && assessment.checks.at(-1)?.issues.length === 0 && !assessment.ready) dueOn = earliest;
  if (finalPrep && finalPrep < dueOn) dueOn = finalPrep;
  const mockDue = waiting.length ? null : dueOn < earliest ? earliest : dueOn;
  const requested = preferences.mockDate;
  const mockDate = !waiting.length && requested && requested >= today && requested >= earliest && (!examDate || requested < examDate) &&
      !logs.some(log => log.date === requested) && studyAvailability(requested, profile.preferences).minutes >= 5
    ? requested : null;
  const planFor = (count: number, length: number, history = logs) => schedule({
    today, startOn, examDate, preferences: profile.preferences, logs: history, days: count, minutes: length, mockDate,
    mockDue, focus: guidance.focus, due: summary.due,
    method: guidance.focus ? guidance.strategies?.[guidance.focus]?.method : undefined,
  });
  let slots = ended || paused ? [] : planFor(days, minutes);
  // 从复习页返回时保留已开始的专项。按原科目提交后才用新频次扣除本周已完成次数。
  if (!ended && !paused && assessment.canReduce && !logs.some(log => log.date === today) &&
      library.some(note => note.history.at(-1)?.date === today)) {
    const morning = summarizeRecallNotes(getReviewLibrary(repos, profileId, today, true), today);
    const wasReduced = !recallHold(morning);
    if (wasReduced !== canReduce) {
      const prior = planFor(preferences.days ?? (wasReduced ? 2 : 3), preferences.minutes ?? (wasReduced ? 30 : 45));
      const started = prior.find(slot => slot.date === today);
      if (started && started.kind !== "mock") {
        const finished: MaintenanceLog = { ...started, note: "" };
        const later = planFor(days, minutes, [...logs, finished]);
        slots = [started, ...later];
      }
    }
  }
  const nextMockOn = ended || paused ? null : slots.find(slot => slot.kind === "mock")?.date ?? mockDate;
  const reason = [
    waiting.length ? "仍有整卷待批改。先订正原记录，暂不自动消耗新卷。" :
      assessment.canReduce ? "最近两份独立新卷均达到训练线。" :
      assessment.ready ? "距离上次验收已满 28 天，需要新卷复测。" :
        guidance.focus ? guidance.reason : "近期整卷证据还不足以支持减量。",
    hold,
  ].join("");
  return {
    cycleId: cycle.id, today, startOn, examDate, ended, paused, preferences, canReduce, reason, days, minutes,
    due: summary.due, overdue: summary.overdue, mockDue, nextMockOn, mockDate,
    assessment, targetScore: goal?.targetScore,
    waiting: waiting.map(row => ({ date: row.date, paper: row.paper, winter: row.date < startOn })),
    slots, todayTask: slots.find(slot => slot.date === today) ?? null,
    doneToday: logs.find(log => log.date === today) ?? null, logs,
  };
}

export type MaintenanceView = NonNullable<ReturnType<typeof getMaintenanceView>>;

const commandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("settings"), preferences: preferenceSchema, expected: preferenceSchema }),
  z.object({ action: z.literal("complete"), kind: z.string(), minutes: z.number().int().min(1).max(600),
    note: z.string().trim().min(2).max(160).regex(/[\p{L}\p{N}]/u) }),
  z.object({ action: z.literal("rest"), kind: z.string() }),
  z.object({ action: z.literal("mock"), score: mockInput, prior: mockInput.optional() }),
]);

function equalPrefs(a: MaintenancePreferences, b: MaintenancePreferences) {
  return a.paused === b.paused && a.days === b.days && a.minutes === b.minutes && (a.mockDate ?? null) === (b.mockDate ?? null);
}

function equalScore(a: FullMockResult, b: FullMockResult) {
  return (Object.keys(a) as Array<keyof FullMockResult>).every(key => a[key] === b[key]) &&
    (Object.keys(b) as Array<keyof FullMockResult>).every(key => a[key] === b[key]);
}

type Save = { ok: true } | { ok: false; error: string };
const stale: Save = { ok: false, error: "安排或记录已有变化，请刷新后核对。" };

export function saveMaintenance(
  repos: Repositories, profileId: string, today: string, cycleId: string, renderedOn: string, raw: unknown,
): Save {
  if (!isISODate(today) || renderedOn !== today) return stale;
  const parsed = commandSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "请核对时间、分项成绩和练习笔记。" };
  const command = parsed.data;
  return repos.transaction<Save>(() => {
    const view = getMaintenanceView(repos, profileId, today);
    const profile = repos.learner.getProfile();
    if (profile?.id !== profileId || !view || cycleId !== view.cycleId) return stale;
    const log = (entry: MaintenanceLog): Save => {
      repos.studyCycles.saveMaintenanceLog(profileId, cycleId, entry);
      return { ok: true };
    };
    if (command.action === "settings") {
      if (view.ended || !equalPrefs(command.expected, view.preferences)) return stale;
      const { mockDate } = command.preferences;
      if (mockDate) {
        if (view.waiting.length) return { ok: false, error: "请先在原卷上补填写译批改结果，再预约复测。" };
        const last = view.logs.findLast(row => row.mock)?.date ??
          repos.studyCycles.listMocks(profileId).findLast(row => row.cycleId === cycleId)?.date;
        if (mockDate < today || diffDays(today, mockDate) > 90 || (view.examDate && mockDate >= view.examDate) ||
            (last && diffDays(last, mockDate) < MOCK_STANDARD.gapDays) || (mockDate === today && view.doneToday) ||
            studyAvailability(mockDate, profile.preferences).minutes < 5) {
          return { ok: false, error: "请选今后 90 天内、考试前尚未完成任务的学习日，距上次整卷至少 3 天。" };
        }
      }
      repos.studyCycles.saveMaintenance(profileId, cycleId, command.preferences);
      return { ok: true };
    }
    if (command.action === "mock") {
      const score = command.score;
      if (score.cycleId !== cycleId || score.date > today || score.date < view.startOn) return stale;
      if (score.reviewFailed && score.writingPassed && score.translationPassed) {
        return { ok: false, error: "请核对作文和翻译的批改结果。" };
      }
      const previous = view.logs.find(row => row.date === score.date)?.mock;
      if (previous) {
        if (equalScore(previous, score)) return { ok: true };
        if (!command.prior || !equalScore(previous, command.prior) || previous.paper !== score.paper) return stale;
      } else if (command.prior || score.date !== today || view.todayTask?.kind !== "mock") return stale;
      const key = mockPaperIdentity(score.paper);
      const other = [...repos.studyCycles.listMocks(profileId),
        ...repos.studyCycles.listMaintenanceLogs(profileId).flatMap(entry => entry.mock ? [entry.mock] : [])];
      if ((!previous && other.some(row => mockPaperIdentity(row.paper) === key)) ||
          (score.fresh && !previous?.fresh && paperSeenInDrills(repos, profileId, score.paper, score.date))) {
        return { ok: false, error: "这份卷已有使用记录，请换一份新卷或核对首答状态。" };
      }
      const paper = cleanMockPaper(score.paper);
      return log({ date: score.date, kind: "mock", title: practices.mock[0], minutes: score.elapsedMinutes, note: paper, mock: { ...score, paper } });
    }
    const task = view.todayTask;
    if (!task || task.kind !== command.kind) return stale;
    if (command.action === "rest") return log({ date: today, kind: "rest", title: "今天休息", minutes: 0, note: "" });
    if (task.kind === "mock") return stale;
    return log({ date: today, kind: task.kind, title: task.title, minutes: command.minutes, note: command.note });
  });
}
