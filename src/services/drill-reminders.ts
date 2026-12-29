import { cycleAvailability } from "@/domain/study-cycle";
import type { NoteCheck } from "@/domain/models";
import { paperCue, paperDetail, type PaperPractice } from "@/domain/paper-practice";
import { addDays, formatDisplayDate } from "@/lib/date";
import type { Repositories } from "@/repositories/ports";

// 按时完成时是第 1、3、7 天；间隔从实际核对日开始，未想起则次日从第一轮重练。
const intervals = [1, 2, 4];
export const MAX_RECALL_NOTES = 15;
export const RETENTION_DAYS = 14;

type RecallCheck = Pick<NoteCheck, "date" | "evidence"> & { outcome: NoteCheck["outcome"] | "checked" };

// 换题记录按行保存卷名、题号和核对依据。用过的试卷不再作为陌生整卷。
export function getTransferPapers(repos: Repositories, profileId: string, date: string): string[] {
  return repos.records.listNoteChecks(profileId, date)
    .filter(check => check.outcome === "transfer")
    .map(check => check.evidence.split("\n")[0]);
}

export interface RecallNote {
  id: string;
  title: string;
  note: string;
  date: string;
  paperPractice?: PaperPractice;
  journal?: boolean;
  /** 到期后尚未遇到可用的学习日。保留原日期，以便本人主动加练。 */
  restGrace?: boolean;
  dueOn: string | null;
  round: number;
  complete: boolean;
  verified: boolean;
  retained: boolean;
  history: RecallCheck[];
}

/** 计划内的勾选只算核对，不能当成独立复现或换题做对。 */
function advance(note: RecallNote, check: RecallCheck) {
  if (note.date >= check.date || (note.dueOn && note.dueOn > check.date) ||
      note.history.at(-1)?.date === check.date) return;
  if (note.complete && (check.outcome === "checked" || check.outcome === "recalled")) return;
  const lastTransfer = note.verified ? note.history.at(-1) : undefined;
  note.history.push(check);
  if (check.outcome === "missed") {
    note.round = 1;
    note.dueOn = addDays(check.date, intervals[0]);
    note.complete = note.verified = note.retained = false;
  } else if (note.round < intervals.length) {
    note.dueOn = addDays(check.date, intervals[note.round]);
    note.round++;
  } else {
    note.complete = true;
    note.dueOn = null;
    note.verified = check.outcome === "transfer";
    if (note.verified && lastTransfer && check.date >= addDays(lastTransfer.date, RETENTION_DAYS)) {
      note.retained = true;
    }
  }
}

type GuidedNote = ReturnType<Repositories["records"]["listGuidedNotes"]>[number];

/** 每条新笔记会产生三次复习。用前一天结束时已知的负担决定名额，不因当天先做新题还是先复习而变化。 */
export function newNoteLimit(repos: Repositories, profileId: string, today: string): 0 | 1 | 2 {
  const carry = getRecallNotes(repos, profileId, addDays(today, -1));
  const due = carry.filter(row => row.dueOn && row.dueOn <= today);
  if (due.length >= 12) return 0;
  // 连续三个核对日每次最多三条时，先按一天一条新笔记试排。积压两批先清旧题。
  const recent = new Map<string, number>();
  const from = addDays(today, -7);
  for (const row of carry) {
    for (const { date } of row.history) {
      if (date >= from) recent.set(date, (recent.get(date) ?? 0) + 1);
    }
  }
  const dates = [...recent.keys()].sort().slice(-3);
  if (dates.length === 3 && dates.every(date => recent.get(date)! <= 3)) {
    if (due.length >= 6) return 0;
    if (due.length >= 3) return 1;
  }
  if (due.length > 6 || due.some(row => row.history.at(-1)?.outcome === "missed")) return 1;
  return 2;
}

// 同日同优先级按固定科目轮换，避免永远只复习排在前面的科目。新增记录只影响当天尚未开始的轮次。
function selectDaily(rows: GuidedNote[]) {
  const byDate = new Map<string, GuidedNote[]>();
  const selected = new Set<string>();
  for (const row of rows) {
    if (row.contentId === "recall" || row.resume) continue;
    if (!row.notePlan || row.notePlan.intent === "pin") selected.add(row.taskId);
    const group = byDate.get(row.date) ?? [];
    group.push(row);
    byDate.set(row.date, group);
  }
  for (const [date, group] of byDate) {
    const limit = Math.min(2, ...group.map(item => item.notePlan?.limit ?? 2));
    const count = limit - group.filter(row => selected.has(row.taskId)).length;
    if (count <= 0) continue;
    const offset = Math.floor(Date.parse(date) / 86400000) % 4;
    const score = (row: GuidedNote) => {
      if (row.paperPractice?.result === "wrong") return 20;
      if (row.paperPractice?.result === "unsure") return 15;
      if (row.contentId === "correction") return 10;
      const index = ["listening", "reading", "writing", "translation"].indexOf(row.contentId);
      return (index + offset + 4) % 4;
    };
    const candidates = group.filter(row => row.notePlan?.intent === "auto" &&
      row.paperPractice?.result !== "correct" && row.paperPractice?.result !== "pending");
    candidates.sort((a, b) => score(b) - score(a) || a.taskId.localeCompare(b.taskId));
    for (const row of candidates.slice(0, count)) selected.add(row.taskId);
  }
  return selected;
}

/** 合并两种来源，按计划日期重放。旧版记录不回写，保留手动核对的完整历史。 */
export function getReviewLibrary(repos: Repositories, profileId: string, today: string, beforeChecks = false): RecallNote[] {
  const rows = repos.records.listGuidedNotes(profileId, "0001-01-01", today);
  const selected = selectDaily(rows);
  const notes = new Map<string, RecallNote>();
  const byDate = new Map<string, string[]>();
  const checks: Array<RecallCheck & { taskId: string }> = [...repos.records.listNoteChecks(profileId, today)];
  for (const row of rows) {
    if (row.resume) continue;
    if (row.contentId === "recall") {
      // 无逐条勾选字段的旧版只显示过第 1/3/7 天的笔记，不能顺手消掉其他积压项。
      const ids = row.recalledTaskIds ?? [1, 3, 7].flatMap(gap => byDate.get(addDays(row.date, -gap)) ?? []);
      for (const taskId of ids) checks.push({ taskId, date: row.date, outcome: "checked", evidence: "" });
      continue;
    }
    if (notes.has(row.taskId)) continue;
    const items = byDate.get(row.date) ?? [];
    items.push(row.taskId);
    byDate.set(row.date, items);
    const paper = row.paperPractice;
    const promoted = row.notePlan?.promotedOn;
    const extra = promoted && promoted <= today ? promoted : null;
    const journal = !selected.has(row.taskId) && !extra;
    notes.set(row.taskId, {
      id: row.taskId,
      title: `${formatDisplayDate(row.date)} · ${paper ? paperCue(paper) : row.title}`,
      note: paper ? `${paperDetail(paper)}\n${row.note}` : row.note,
      paperPractice: paper, date: row.date, dueOn: journal ? null : addDays(extra ?? row.date, intervals[0]), round: 1,
      complete: false, verified: false, retained: false, history: [],
      ...(journal ? { journal: true } : {}),
    });
  }
  for (const { taskId, date, outcome, evidence } of checks.sort((a, b) => a.date.localeCompare(b.date))) {
    const item = notes.get(taskId);
    if (item && !item.journal && (date < today || (!beforeChecks && date === today))) advance(item, { date, outcome, evidence });
  }
  const list = [...notes.values()];
  markRestGrace(repos, profileId, list, today);
  return list.sort((a, b) =>
    a.dueOn && b.dueOn ? a.dueOn.localeCompare(b.dueOn) :
      a.dueOn ? -1 : b.dueOn ? 1 : b.date.localeCompare(a.date));
}

// 只检查从昨天向前连续的休息日。已错过一个可学日的旧账不会因后来休假而消失。
function markRestGrace(repos: Repositories, profileId: string, notes: RecallNote[], today: string) {
  const first = notes.reduce((date, item) => item.dueOn && item.dueOn < date ? item.dueOn : date, today);
  if (first === today) return;
  const profile = repos.learner.getProfile();
  if (profile?.id !== profileId) return;
  const cycle = repos.studyCycles.getLatest(profileId);
  const overrides = new Map(cycle?.intensiveMinutes
    ? repos.studyCycles.listDayOverrides(profileId, cycle.id).map(row => [row.date, row.minutes]) : []);
  const through = addDays(today, -1);
  const budgets = new Map(repos.studyCycles.listDailyBudgets(profileId, first, through)
    .map(row => [row.date, row.availableMinutes]));
  const logs = new Map(repos.studyCycles.listMaintenanceLogs(profileId).map(row => [row.date, row.minutes]));
  let since = today;
  for (let date = through; date >= first; date = addDays(date, -1)) {
    const intensive = cycle && date >= cycle.startOn && date <= cycle.endOn ? cycle.intensiveMinutes : null;
    const base = cycleAvailability(date, profile.preferences, intensive);
    const minutes = base.restReason === "lunar-new-year" ? 0 :
      logs.get(date) ?? budgets.get(date) ?? overrides.get(date) ?? base.minutes;
    if (minutes >= 5) break;
    since = date;
  }
  for (const item of notes) {
    if (item.dueOn && item.dueOn >= since && item.dueOn < today) item.restGrace = true;
  }
}

export function getRecallNotes(repos: Repositories, profileId: string, today: string) {
  return getReviewLibrary(repos, profileId, today).filter(item => !item.journal);
}

export function summarizeRecallNotes(library: RecallNote[], today: string) {
  const notes = library.filter(item => !item.journal);
  const due = notes.filter(item => item.dueOn && item.dueOn <= today);
  const upcoming = notes.filter(item => item.dueOn && item.dueOn > today);
  const next = due[0];
  return {
    total: notes.length, archived: library.length - notes.length, due: due.length, upcoming: upcoming.length,
    retrying: notes.filter(item => item.history.at(-1)?.outcome === "missed").length,
    overdue: due.filter(item => !item.restGrace && item.dueOn! < today).length,
    complete: notes.length - due.length - upcoming.length,
    verified: notes.filter(item => item.verified).length,
    retained: notes.filter(item => item.retained).length,
    remaining: due.length + upcoming.length,
    nextOn: upcoming[0]?.dueOn ?? null,
    first: next ? { id: next.id, title: next.title } : null,
  };
}

/** Auto-selected notes can change until the end of the day. Always describe the current queue. */
export function noteScheduleLabel(note: RecallNote, today: string) {
  if (note.journal) return "已存档 · 未排入复习";
  if (note.retained) return "已通过间隔复测";
  if (note.verified) return "已通过换题验证";
  if (note.complete || !note.dueOn) return "已完成三轮核对";
  const when = note.dueOn === today ? "今天" : note.dueOn === addDays(today, 1) ? "明天" : formatDisplayDate(note.dueOn);
  return `第 ${note.round} 轮复习 · ${when}到期`;
}

/** 整卷成绩与复习进度分开保存，寒假和开学共用减量条件。 */
export function recallHold(summary: Pick<ReturnType<typeof summarizeRecallNotes>, "overdue" | "retrying" | "due">) {
  if (summary.overdue) return `还有 ${summary.overdue} 条逾期笔记。先分批独立复做并核对，再判断能否减量。`;
  if (summary.retrying) return `有 ${summary.retrying} 条笔记上次没想起来。等下次独立复现后再考虑减量。`;
  if (summary.due > 6) return `有 ${summary.due} 条笔记到期，超过一批。先复做一小批，再评估减量。`;
  return "";
}

export function getRecallSummary(repos: Repositories, profileId: string, today: string) {
  return summarizeRecallNotes(getReviewLibrary(repos, profileId, today), today);
}

/** 今日课内只读本轮的一批；跨轮、已到期和未到期的完整清单由复习页承接。 */
export function drillReminders(
  repos: Repositories,
  profileId: string,
  today: string,
  cycle = repos.studyCycles.getLatest(profileId),
) {
  if (!cycle?.intensiveMinutes || cycle.profileId !== profileId ||
      today <= cycle.startOn || today > cycle.endOn) return [];
  return getRecallNotes(repos, profileId, today)
    .filter(item => item.date >= cycle.startOn && item.dueOn && item.dueOn <= today)
    .slice(0, MAX_RECALL_NOTES)
    .map(({ id, title, note, dueOn, round, paperPractice, restGrace }) => ({
      id, title, note, round, paperPractice, overdue: !restGrace && dueOn! < today,
    }));
}
