import { z } from "zod";
import { cleanMockPaper, mockPaperIdentity } from "@/domain/full-mock";
import { cycleAvailability } from "@/domain/study-cycle";
import { studyAvailability } from "@/domain/study-availability";
import { addDays, isISODate, todayISO } from "@/lib/date";
import type { Repositories } from "@/repositories/ports";
import { getRecallNotes, getReviewLibrary, RETENTION_DAYS, type RecallNote } from "./drill-reminders";

const check = z.object({
  taskId: z.string().min(1).max(128),
  date: z.string().refine(isISODate),
  dueOn: z.string().refine(isISODate).nullable(),
  outcome: z.enum(["missed", "recalled", "transfer"]),
  paper: z.string().trim().max(80).optional(),
  question: z.string().trim().max(30).optional(),
  evidence: z.string().trim().max(160).default(""),
});

export type CheckInput = z.input<typeof check>;

export type NoteRestMode = "available" | "rest" | "locked";

/** Resolve one calendar against the same preferences, cycle and exceptions. Never create future plans. */
export function noteRestCalendar(repos: Repositories, profileId: string, dates: string[]): NoteRestMode[] {
  const profile = repos.learner.getProfile();
  if (!profile || profile.id !== profileId) return dates.map(() => "locked");
  const cycle = repos.studyCycles.getLatest(profileId);
  const maintenance = cycle?.intensiveMinutes && dates.some(date => date > cycle.endOn);
  const paused = maintenance && repos.studyCycles.getMaintenance(profileId, cycle.id)?.paused;
  const daysOff = new Set(maintenance && !paused ? repos.studyCycles.listMaintenanceLogs(profileId, cycle.id)
    .filter(log => log.kind === "rest").map(log => log.date) : []);
  let overrides: Map<string, number> | undefined;
  return dates.map(date => {
    const intensive = cycle && date >= cycle.startOn && date <= cycle.endOn ? cycle : null;
    const availability = cycleAvailability(date, profile.preferences, intensive?.intensiveMinutes);
    if (availability.restReason === "lunar-new-year") return "locked";
    if (maintenance && date > cycle.endOn && (paused || daysOff.has(date))) return "rest";
    let budget = repos.plan.getPlan(profileId, date)?.availableMinutes;
    if (intensive?.intensiveMinutes && budget === undefined) {
      overrides ??= new Map(repos.studyCycles.listDayOverrides(profileId, intensive.id)
        .map(day => [day.date, day.minutes]));
      budget = overrides.get(date);
    }
    return (budget ?? availability.minutes) > 0 ? "available" : "rest";
  });
}

export function noteRestStatus(repos: Repositories, profileId: string, today: string) {
  return noteRestCalendar(repos, profileId, [today])[0];
}

export function nextVerificationDate(note: RecallNote) {
  const last = note.history.at(-1);
  return note.complete && last && !note.retained ? addDays(last.date, note.verified ? RETENTION_DAYS : 1) : null;
}

function proofKey(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function questionKey(text: string) {
  return proofKey(text).replace(/^(?:第|q)?0*(\d+)(?:题)?$/, "$1");
}

function usedQuestion(notes: RecallNote[], paper: string, question: string) {
  const matches = (name: string, item: string) =>
    mockPaperIdentity(paper) === mockPaperIdentity(name) && questionKey(question) === questionKey(item);
  return notes.some(note => {
    if (note.paperPractice && matches(note.paperPractice.paper, note.paperPractice.question)) return true;
    return note.history.some(check => {
      if (check.outcome !== "transfer") return false;
      const [name, item] = check.evidence.split("\n");
      return !!item && matches(name, item);
    });
  });
}

export function promoteJournalNote(repos: Repositories, profileId: string, taskId: string, renderedOn: string) {
  return repos.transaction(() => {
    const today = todayISO();
    if (today !== renderedOn || noteRestStatus(repos, profileId, today) === "locked") return false;
    const note = getReviewLibrary(repos, profileId, today).find(row => row.id === taskId);
    return !!note?.journal && repos.records.promoteNote(profileId, taskId, today);
  });
}

export function submitNoteCheck(repos: Repositories, profileId: string, raw: unknown) {
  const parsed = check.safeParse(raw);
  const fail = (error: string) => ({ ok: false as const, error });
  if (!parsed.success) return fail("核对内容有误，请检查笔记和自评结果。");
  const { taskId, dueOn, date, outcome } = parsed.data;
  return repos.transaction(() => {
    const today = todayISO();
    if (date !== today) return fail("日期已变，请刷新后再核对。");
    const profile = repos.learner.getProfile();
    if (!profile || profile.id !== profileId) return fail("请先完成学习设置。");
    if (studyAvailability(today, profile.preferences).restReason === "lunar-new-year") {
      return fail("初一休息，笔记会保留到下次。");
    }
    const notes = getRecallNotes(repos, profileId, today);
    const note = notes.find(item => item.id === taskId);
    if (!note || note.dueOn !== dueOn || note.history.at(-1)?.date === today) {
      return fail("核对记录已变更，请刷新查看进度。");
    }
    if (dueOn && dueOn > today) return fail("还未到复习日期，可以先浏览记录。");
    const checkOn = nextVerificationDate(note);
    if (note.complete && (outcome === "recalled" ||
        (outcome === "transfer" && (!checkOn || checkOn > today)))) {
      return fail("请等到下次验证日期，再用新题检验。");
    }
    let evidence = "";
    if (outcome === "transfer") {
      if (note.round < 3) return fail("完成前两轮核对后，再换题验证。");
      const paper = cleanMockPaper(parsed.data.paper ?? "");
      const question = cleanMockPaper(parsed.data.question ?? "");
      const reason = parsed.data.evidence;
      if (!proofKey(paper) || !proofKey(question) || proofKey(reason).length < 4) {
        return fail("请写下新题卷名、题号和至少 4 个字的判断依据。");
      }
      evidence = [paper, question, reason].join("\n");
      if (evidence.length > 160) return fail("卷名、题号和依据合计最多 158 字，请精简。");
      if (usedQuestion(getReviewLibrary(repos, profileId, today), paper, question)) return fail("这道题已有练习记录，请换一道新题。");
      if (repos.studyCycles.listMocks(profileId).some(row => row.date <= today && mockPaperIdentity(row.paper) === mockPaperIdentity(paper)) ||
          repos.studyCycles.listMaintenanceLogs(profileId).some(row => row.date <= today && row.mock && mockPaperIdentity(row.mock.paper) === mockPaperIdentity(paper))) {
        return fail("这份卷子已经做过整卷，请换一份新卷。");
      }
    }
    repos.records.saveNoteCheck(profileId, { taskId, date, outcome, evidence });
    const updated = getRecallNotes(repos, profileId, today).find(item => item.id === taskId);
    if (!updated || updated.history.at(-1)?.date !== today) throw new Error("核对记录未能保存");
    return {
      ok: true as const, nextOn: updated.dueOn, verified: updated.verified,
      retained: updated.retained, checkOn: nextVerificationDate(updated),
    };
  });
}
