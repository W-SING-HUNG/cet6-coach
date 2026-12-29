import {
  getPhaseLengths,
  getStudyCycleEndDate,
  type IntensiveOptions,
  type StudyCycleCalendar,
  type StudyCyclePhaseKind,
} from "@/domain/study-cycle";
import { MIN_TASK_MINUTES } from "@/domain/planner";
import { getRecallSummary, recallHold } from "./drill-reminders";
import { assessMocks, mockLimitations } from "@/domain/full-mock";
import { mockSchedule, RESERVED_MOCK_MINUTES, suggestMockDates, type MockSlot } from "@/domain/intensive-plan";
import type { FullMockResult } from "@/domain/models";
import { mockGuidance, type MockGuidance } from "@/domain/mock-guidance";
import { SECTION_LABELS } from "@/domain/paper";
import { estimateReadingSectionMinutes } from "@/domain/reading-target";
import { addDays, diffDays, formatDisplayDate, isISODate } from "@/lib/date";
import type { Repositories } from "@/repositories/ports";
import { baselinePracticeFocus, cycleCalendar, cycleContext, cycleReadingSelection } from "./cycle-training";
import { completedPlanMinutes, ensurePlan, minutesBeforeMock } from "./plan";
import { listReadingTargetCandidates } from "./reading-plan";
import type { StudyCycleEvidence } from "./study-cycle-evidence";

interface Milestone {
  kind: StudyCyclePhaseKind;
  target: string;
  status: "upcoming" | "open" | "met" | "missed";
  progress: string;
}

interface Guidance {
  message: string;
  action: { label: string; href: string } | null;
  risk: boolean;
}

export interface StudyCycleView extends Guidance {
  intensive: {
    cycleId: string;
    results: FullMockResult[];
    schedule: MockSlot[];
    assessment: ReturnType<typeof assessMocks>;
    guidance: MockGuidance;
  } | null;
  calendar: StudyCycleCalendar;
  evidence: StudyCycleEvidence;
  milestones: Milestone[];
}

export function cycleExamDate(repos: Repositories, profileId: string, today: string): string | null {
  const profile = repos.learner.getProfile();
  if (profile?.id !== profileId || profile.preferences.examCountdownPaused) return null;
  const examDate = repos.learner.getGoal(profileId)?.examDate;
  return examDate && examDate >= today ? examDate : null;
}

export function startStudyCycle(
  repos: Repositories,
  profileId: string,
  startOn: string,
  today: string,
  expectedStartOn?: string,
  intensive?: IntensiveOptions,
  expectedCycleId?: string,
): { ok: true } | { ok: false; error: string } {
  if (!isISODate(startOn) || startOn < today) return { ok: false, error: "请选择今天或以后的开始日期。" };
  return repos.transaction(() => {
    const profile = repos.learner.getProfile();
    if (profile?.id !== profileId || !repos.learner.getGoal(profileId)) {
      return { ok: false, error: "请先完成初始设置。" };
    }
    const latest = repos.studyCycles.getLatest(profileId);
    const scheduled = latest && latest.endOn >= latest.startOn && latest.endOn >= today;
    if (expectedStartOn !== undefined) {
      if (!scheduled || latest.startOn !== expectedStartOn || latest.startOn <= today ||
          (expectedCycleId !== undefined && latest.id !== expectedCycleId)) {
        return { ok: false, error: "已有安排发生变化，请刷新后查看本轮计划。" };
      }
    } else if (scheduled) {
      return { ok: false, error: "本轮计划已经保存，请刷新查看。本轮结束后可以再开下一轮。" };
    }
    const endOn = getStudyCycleEndDate(startOn, cycleExamDate(repos, profileId, today), intensive);
    if (!endOn) return { ok: false, error: "请把开始日期选在考试前，或在设置里更新考期。" };
    const proposed = { profileId, startOn, endOn, intensiveMinutes: intensive?.minutes ?? null };
    const calendar = cycleCalendar(repos, proposed, today, profile.preferences);
    if (!calendar.days.some((day) => day.availableMinutes >= MIN_TASK_MINUTES)) {
      return { ok: false, error: "这段时间没有一天能安排练习。请先设置学习时间或换个开始日期。" };
    }
    const reserved = intensive?.reservedMockDates;
    if (reserved !== undefined) {
      const suggested = suggestMockDates(calendar, today);
      if (!Array.isArray(reserved) || !reserved.length || reserved.length !== suggested.length ||
          suggested.some((date, i) => reserved[i] !== date || repos.plan.getPlan(profileId, date))) {
        return { ok: false, error: "整卷预留日期与当前安排不一致，请刷新后重新确认日期。" };
      }
    }
    if (scheduled) repos.studyCycles.shorten(profileId, addDays(latest.startOn, -1));
    const cycle = repos.studyCycles.create(profileId, {
      startOn, endOn, intensiveMinutes: proposed.intensiveMinutes,
      phaseLengths: getPhaseLengths(calendar.days.length, Boolean(intensive)),
    });
    for (const date of reserved ?? []) {
      repos.studyCycles.setDayOverride(profileId, cycle.id, date, RESERVED_MOCK_MINUTES);
    }
    // 已经打开过「今日」也立即采用本轮安排。保存失败时，整轮和当天计划一起回滚。
    ensurePlan(repos, profileId, today, { force: true });
    return { ok: true };
  });
}

function getMilestones(calendar: StudyCycleCalendar, evidence: StudyCycleEvidence, today: string): Milestone[] {
  return calendar.phases.map((phase, index) => {
    const activity = evidence.phases[index];
    const kind = phase.kind;
    let met = activity.firstSections > 0;
    let target = kind === "baseline"
      ? "独立做完 1 个首次作答的阅读大题，记下正确率和用时。"
      : "换一组阅读材料，独立完成 1 个首次作答的大题，检查方法能否用到新题上。";
    let progress = `首次完整作答 ${activity.firstSections} 个大题`;
    if (kind === "targeted") {
      const targetDays = Math.min(2, diffDays(phase.startOn, phase.endOn) + 1);
      const focus = baselinePracticeFocus(evidence);
      const suggestion = focus
        ? `摸底时「${SECTION_LABELS[focus.sectionType]}」答对 ${focus.correct}/${focus.total} 题，建议优先练这一类。`
        : "选一个薄弱题型集中练习，做完核对错因。";
      target = `${suggestion}本阶段至少分 ${targetDays} 天练习，按有训练记录的天数统计。`;
      met = activity.activeDays >= targetDays;
      progress = `已练 ${activity.activeDays} 天，完成 ${activity.completedTasks} 项计划任务`;
    }
    if (kind === "checkpoint") {
      if (evidence.baseline) {
        target = "限时做完另一份试卷上首次作答的同题型大题，和摸底结果对照。";
        met = evidence.comparable;
        progress = met ? "已有同题型的两次成绩可对照" : "还缺一次同题型新题的完整作答";
      } else {
        target = "限时独立做完 1 个首次作答的阅读大题，记录本次表现。";
      }
    }
    const status = today < phase.startOn ? "upcoming" : met ? "met" : today > phase.endOn ? "missed" : "open";
    return { kind, target, status, progress };
  });
}

const settingsAction = { href: "/settings#study-weekly-rest", label: "查看学习时间" };
const papersAction = { href: "/practice/papers", label: "查看真题库" };

function guidance(
  repos: Repositories,
  profileId: string,
  today: string,
  calendar: StudyCycleCalendar,
  evidence: StudyCycleEvidence,
  milestones: Milestone[],
): Guidance {
  const missed = milestones.filter((item) => item.status === "missed");
  const current = calendar.currentPhase;
  if (calendar.state === "ended") {
    const incomplete = missed.length ? `本轮已按期结束，还有 ${missed.length} 项阶段目标未达成。` : "本轮阶段目标均已达成。";
    const result = evidence.comparable ? "对照两次阅读的正确率与用时，选出下轮重点。" : "本轮缺少可对照的摸底和复测记录，暂时无法判断变化。";
    return { message: incomplete + result, risk: missed.length > 0 || !evidence.comparable, action: null };
  }
  const checkpoint = calendar.phases.find((phase) => phase.kind === "checkpoint");
  if (checkpoint && today < checkpoint.startOn) {
    const baseline = evidence.phases.find((phase) => phase.kind === "baseline");
    const minutes = baseline?.sections.length
      ? Math.min(...baseline.sections.map((item) => estimateReadingSectionMinutes(item.sectionType)))
      : estimateReadingSectionMinutes("reading.banked_cloze");
    if (!calendar.days.some((day) => day.date >= checkpoint.startOn && day.availableMinutes >= minutes)) {
      return { risk: true, message: `复测阶段目前排不下一组完整阅读。请在 ${formatDisplayDate(checkpoint.startOn)} 至截止日之间，至少留出一天能连续练 ${minutes} 分钟。`, action: settingsAction };
    }
  }
  if (!current) {
    return { message: `${formatDisplayDate(calendar.startOn)} 开始，届时从「今日」进入第一项训练。`, risk: false, action: null };
  }
  const milestone = milestones[current.number - 1];
  const available = calendar.days.filter((day) => day.date >= today && day.date <= current.endOn && day.availableMinutes > 0);
  const remaining = available.map((day) => {
    if (day.date !== today) return day.availableMinutes;
    const done = completedPlanMinutes(repos, profileId, repos.plan.getPlan(profileId, today));
    return Math.max(0, day.availableMinutes - done);
  });
  const prefix = missed.length ? `之前有 ${missed.length} 项未达成，保留记录，按当前阶段继续。` : "";
  if (milestone.status === "met") {
    return { message: prefix + (current.kind === "checkpoint" ? "本次复测已记录，可以回看结果。" : "本阶段目标已达成，剩下的学习日可继续按计划练习。"), risk: false, action: null };
  }
  if (!remaining.some((minutes) => minutes >= MIN_TASK_MINUTES)) {
    if (today === current.endOn) {
      return { risk: true, message: prefix + "今天是本阶段最后一天，可用时间已经用完。已做的练习都会保留，未达成的目标会列入小结。", action: null };
    }
    return { risk: true, message: prefix + "本阶段已没有可排下练习的时间。截止日照旧，可以调整后面的学习时间。", action: settingsAction };
  }
  if (current.kind === "targeted") {
    const activity = evidence.phases[current.number - 1];
    const daysNeeded = Math.min(2, diffDays(current.startOn, current.endOn) + 1) - activity.activeDays;
    const openDays = remaining.filter((minutes, i) =>
      minutes >= MIN_TASK_MINUTES && (available[i].date !== today || !activity.activeToday));
    if (openDays.length < daysNeeded) {
      return { risk: true, message: prefix + `这一阶段还要练 ${daysNeeded} 天，可用的学习日不足。按现有时间先练最需要改进的题型。`, action: settingsAction };
    }
    return { message: prefix + milestone.target, risk: false, action: null };
  }

  const todayBudget = available[0]?.date === today && remaining[0] >= MIN_TASK_MINUTES
    ? remaining[0] : Math.max(...remaining);
  const reading = cycleReadingSelection(repos, profileId, calendar, evidence,
    listReadingTargetCandidates(repos, profileId), todayBudget);
  if (!reading.focus) {
    const need = current.kind === "checkpoint" && evidence.baseline ? "另一份同题型的试卷" : "可供首次作答的阅读大题";
    return { risk: true, message: prefix + `训练池里还缺${need}。请检查已导入的真题，模考保留卷会留给模考。`, action: papersAction };
  }
  const minutes = reading.focus.minutes;
  if (Math.max(...remaining) < minutes) {
    return { risk: true, message: prefix + `本阶段还缺一项约 ${minutes} 分钟的完整练习，剩余学习日都排不下。可以调整一天的可用时间。`, action: settingsAction };
  }
  if (current.kind === "baseline" && !reading.hasComparison) {
    return { risk: true, message: prefix + "可以先做摸底。为了在最后一周对照，还需准备另一份同题型的试卷。", action: papersAction };
  }
  const date = available[remaining.findIndex((amount) => amount >= minutes)].date;
  const lastChance = remaining.filter((amount) => amount >= minutes).length === 1;
  const next = lastChance
    ? `按当前安排，${date === today ? "今天" : formatDisplayDate(date)}是本阶段最后能完成这项练习的日子。请留出约 ${minutes} 分钟。`
    : date === today ? milestone.target : `${formatDisplayDate(date)} 有足够时间完成约 ${minutes} 分钟的练习。`;
  return { message: prefix + next, risk: false, action: null };
}

function intensiveView(
  repos: Repositories, profileId: string, cycleId: string, calendar: StudyCycleCalendar,
  evidence: StudyCycleEvidence, today: string,
): StudyCycleView {
  const results = repos.studyCycles.listMocks(profileId).filter((item) =>
    item.cycleId === cycleId && item.date >= calendar.startOn && item.date <= calendar.endOn && item.date <= today);
  const used = minutesBeforeMock(repos, profileId, repos.plan.getPlan(profileId, today));
  const targetScore = repos.learner.getGoal(profileId)?.targetScore;
  const schedule = mockSchedule(calendar, today, results, used, targetScore);
  const checkpoint = calendar.phases.find((phase) => phase.kind === "checkpoint");
  const guidance = mockGuidance(results, today, targetScore);
  const measured = checkpoint ? assessMocks(results, calendar.endOn, checkpoint.startOn, targetScore, today)
    : { ready: false, canReduce: false, reviewOn: null, checks: [], qualifying: 0, message: "改期后没有剩余的验收日。已做的练习照常保留，需要另找时间补测。" };
  const hold = measured.canReduce ? recallHold(getRecallSummary(repos, profileId, today)) : "";
  const assessment = hold ? {
    ...measured, canReduce: false, message: "两份验收卷已达训练线。" + hold,
  } : measured;
  const milestones = calendar.phases.map((phase, index): Milestone => {
    const activity = evidence.phases[index];
    const attempts = results.filter((result) => result.date >= phase.startOn && result.date <= phase.endOn);
    const targetDays = Math.ceil((diffDays(phase.startOn, phase.endOn) + 1) * 0.65);
    const targeted = phase.kind === "targeted";
    const final = phase.kind === "checkpoint";
    const met = final ? assessment.ready : targeted ? activity.activeDays >= targetDays : attempts.some((attempt) => !mockLimitations(attempt, results).length);
    return {
      kind: phase.kind,
      target: phase.goal + (targeted ? `分至少 ${targetDays} 天留下训练记录。` : ""),
      status: today < phase.startOn ? "upcoming" : met ? "met" : today > phase.endOn ? "missed" : "open",
      progress: final ? `最近两份中单卷达标 ${assessment.qualifying}/2，另核对间隔`
        : targeted ? `已练 ${activity.activeDays}/${targetDays} 天` : `已登记 ${attempts.length} 套，检查首次作答和限时条件`,
    };
  });
  const view = { calendar, evidence, milestones, intensive: { cycleId, results, schedule, assessment, guidance } };
  const ended = calendar.state === "ended";
  const current = calendar.currentPhase;
  const next = schedule.find((slot) => slot.date && !slot.recorded);
  const missed = milestones.filter((item) => item.status === "missed").length;
  const first = calendar.days.find((day) => day.availableMinutes > 0);
  const dayAction = calendar.days.some((day) => day.date > today && day.restReason !== "lunar-new-year")
    ? { label: "调整单日时间", href: "/plan#day-time" } : { label: "查看今日安排", href: "/today" };
  const mockAction = { label: "查看整卷记录", href: "/plan/mocks" };
  if (ended) {
    const summary = missed ? `本轮已结束，还有 ${missed} 项阶段目标未达成。` : "本轮已结束。";
    return { ...view, message: summary + (assessment.ready ? "本轮整卷已达训练线。" : "本轮整卷尚未确认达标。") +
      "后续安排以开学计划的最新记录为准。", risk: !assessment.ready, action: { label: "查看开学计划", href: "/plan#maintenance" } };
  }
  if (!checkpoint) return { ...view, risk: true, message: assessment.message, action: mockAction };
  if (schedule.some(slot => slot.practiceFirst)) {
    return { ...view, risk: true, message: "验收还没达线，暂不追加整卷。" + guidance.next, action: mockAction };
  }
  const missing = schedule.filter((slot) => slot.phase === "checkpoint" && !slot.date).length;
  if (missing) {
    const scheduled = next?.date ? `可先在${formatDisplayDate(next.date)}做${next.label}。` : "";
    const review = results.some((row) => row.date >= checkpoint.startOn) ? "请先核对最近的整卷记录和写译复核结果。" : "";
    return { ...view, risk: true, message: `${scheduled}还有 ${missing} 场验收排不下。每次要连续 130 分钟，两次至少间隔 3 天。${review}若假期时间不足，开学后再补测。`,
      action: review ? mockAction : dayAction };
  }
  if (!current) {
    return { ...view, risk: false, message: first
      ? `首次学习在 ${formatDisplayDate(first.date)}。请按下方整卷安排准备真题、配套音频和答案，验收卷提前留好。`
      : "当前没有可用学习日，请检查时间设置。", action: first ? null : settingsAction };
  }
  const prefix = missed ? `前面有 ${missed} 项未达成，截止日保持不变。` : "";
  const weak = guidance.reason;
  if (current.kind === "checkpoint" && !next) {
    return { ...view, message: prefix + assessment.message, risk: !assessment.canReduce, action: hold ? { label: "查看复习笔记", href: "/review#notes" } : mockAction };
  }
  if (next?.date === today) {
    return { ...view, message: prefix + `今天做${next.label}。准备未见过的真题、音频和计时器，连续留出 130 分钟。`, risk: false, action: null };
  }
  const insufficient = schedule.some((slot) => slot.phase === current.kind && !slot.date);
  const hint = insufficient ? "留出验收时间和两次模考的间隔后，本阶段排不下整卷，先按今日计划练习。" :
    next?.date ? `下次整卷安排在 ${formatDisplayDate(next.date)}。` : current.goal;
  return { ...view, message: prefix + weak + hint, risk: insufficient, action: insufficient ? dayAction : null };
}

export function getStudyCycleView(repos: Repositories, profileId: string, today: string): StudyCycleView | null {
  const cycle = repos.studyCycles.getLatest(profileId);
  if (!cycle || cycle.endOn < cycle.startOn) return null;
  const profile = repos.learner.getProfile();
  if (profile?.id !== profileId) return null;
  const { calendar, evidence } = cycleContext(repos, cycle, today, profile.preferences);
  if (cycle.intensiveMinutes) return intensiveView(repos, profileId, cycle.id, calendar, evidence, today);
  const milestones = getMilestones(calendar, evidence, today);
  return { calendar, evidence, milestones, intensive: null, ...guidance(repos, profileId, today, calendar, evidence, milestones) };
}
