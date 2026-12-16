import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coachCatalog, coachLessons } from "@/content/coach";
import { createTestDb } from "@/db/client";
import { PAPER_CAUSES } from "@/domain/paper-practice";
import { addDays } from "@/lib/date";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { getRecallNotes, getRecallSummary } from "@/services/drill-reminders";
import { saveFullMock } from "@/services/full-mock";
import { submitGuidedDrill } from "@/services/guided-drill";
import { getMaintenanceView, saveMaintenance } from "@/services/maintenance";
import { submitNoteCheck } from "@/services/note-review";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { getStudyCycleView } from "@/services/study-cycle";

const end = "2027-02-28";
const start = "2027-01-18";
function visit(date: string) {
  vi.setSystemTime(new Date(date + "T12:00:00"));
  return date;
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  visit(start);
});
afterEach(() => vi.useRealTimers());

function setup(db: ReturnType<typeof createTestDb>) {
  const repos = createSqliteRepositories(db);
  const profile = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, targetScore: 600, examCountdownPaused: true });
  if (!profile.ok) throw new Error(profile.error);
  const id = profile.profile.id;
  const cycle = repos.studyCycles.create(id, { startOn: start, endOn: end, intensiveMinutes: 180 });
  function record(date: string, kind = "listening") {
    visit(date);
    const plan = repos.plan.savePlan(id, {
      date, plannedForMinutes: 15, availableMinutes: 180, generatedBy: "deterministic_planner",
      notes: [], warnings: [], tasks: [{
        kind: "guided_drill", skill: "listening", title: "练习",
        contentRef: { contentType: "guided_drill", contentId: kind },
        estimatedMinutes: 15, order: 0, priority: "core", rationale: "先闭卷", status: "pending",
      }],
    });
    return { taskId: plan.tasks[0].id, elapsedMinutes: 15, reflection: "没听到否定", nextStep: "检查否定词后面的动词" };
  }
  function write(date: string) {
    const report = record(date);
    expect(submitGuidedDrill(repos, id, { ...report, paperPractice: {
      paper: "专项 A", question: "第 1 题", skill: "listening", result: "wrong", cause: "pivot",
    } }).ok).toBe(true);
    return report.taskId;
  }
  const score = (date: string, paper: string) => ({
    cycleId: cycle.id, date, paper, elapsedMinutes: 130, listening: 23, reading: 27,
    fresh: true, strict: true, writingPassed: true, translationPassed: true,
  });
  const check = (date: string, fields: Record<string, unknown> = {}) => {
    const note = getRecallNotes(repos, id, visit(date))[0];
    return submitNoteCheck(repos, id, { taskId: note.id, date, dueOn: note.dueOn, outcome: "recalled", ...fields });
  };
  return { id, repos, cycle, record, write, check, score };
}

describe("寒假练习与开学衔接", () => {
  it("每个技能都有五节短课，每项错因都能打开对应科目的短课", () => {
    for (const { skill, lessonId } of Object.values(PAPER_CAUSES)) expect(coachCatalog.get(lessonId)?.track).toBe(skill);
    for (const track of new Set(coachLessons.map(item => item.track))) {
      expect(coachLessons.filter(item => item.track === track)).toHaveLength(5);
    }
  });

  it("三轮核对、换题、两周后用另一题验证，已接触的卷子不能作新卷", () => {
    using db = createTestDb();
    const { id, repos, write, check, score } = setup(db);
    write(start);
    const proof = { outcome: "transfer", paper: "换题 B", question: "Q02", evidence: "转折后改了主意" };
    expect(check("2027-01-19", proof).ok).toBe(false);
    expect(check("2027-01-19")).toMatchObject({ ok: true, nextOn: "2027-01-21" });
    expect(check("2027-01-19").ok).toBe(false);
    expect(check("2027-01-20").ok).toBe(false);
    expect(check("2027-01-21")).toMatchObject({ ok: true, nextOn: "2027-01-25" });
    expect(check("2027-01-25", { ...proof, paper: "专项Ａ", question: "01" }).ok).toBe(false);
    expect(check("2027-01-25", proof)).toMatchObject({ ok: true, verified: true, retained: false, checkOn: "2027-02-08" });
    expect(check("2027-02-06", { outcome: "missed" }).ok).toBe(false);
    expect(check("2027-02-07", { ...proof, question: "3" }).ok).toBe(false);
    expect(check("2027-02-08", { ...proof, question: "第2题" }).ok).toBe(false);
    expect(check("2027-02-08", { ...proof, question: "3" })).toMatchObject({ ok: true, retained: true });
    expect(getRecallSummary(createSqliteRepositories(db), id, "2027-02-08"))
      .toMatchObject({ total: 1, complete: 1, due: 0, verified: 1, retained: 1 });
    for (const paper of ["专项Ａ", "换题Ｂ"]) {
      expect(saveFullMock(repos, id, end, score("2027-02-19", paper)).ok).toBe(false);
    }
    expect(saveFullMock(repos, id, end, { ...score("2027-02-19", "换题Ｂ"), fresh: false }).ok).toBe(true);
    expect(check("2027-02-20", { outcome: "missed" })).toMatchObject({ ok: true, nextOn: "2027-02-21" });
    expect(getRecallSummary(repos, id, end)).toMatchObject({ complete: 0, verified: 0, retained: 0 });
  });

  it("今日没想起的题次日重练，拒绝重复勾选，与复习页共享核对结果", () => {
    using db = createTestDb();
    const { id, repos, record, write, check } = setup(db);
    const taskId = write(start);
    const next = addDays(start, 1);
    const attempt = { ...record(next, "recall"), missedTaskIds: [taskId] };
    expect(submitGuidedDrill(repos, id, { ...attempt, recalledTaskIds: [taskId] }).ok).toBe(false);
    expect(submitGuidedDrill(repos, id, attempt).ok).toBe(true);
    expect(getRecallSummary(repos, id, next)).toMatchObject({ due: 0, retrying: 1, nextOn: "2027-01-20" });
    expect(check(next).ok).toBe(false);
    expect(check("2027-01-20")).toMatchObject({ ok: true, nextOn: "2027-01-22" });
    expect(getRecallSummary(repos, id, "2027-01-20").retrying).toBe(0);
  });

  it("整卷达线后跨期追踪逾期和没想起来的题，重练后再减量，开学训练时长只计一次", () => {
    using db = createTestDb();
    const { id, repos, write, check, score, cycle } = setup(db);
    write("2027-02-26");
    repos.studyCycles.saveMock(id, score("2027-02-19", "验收 A"));
    repos.studyCycles.saveMock(id, score("2027-02-24", "验收 B"));
    const day = visit("2027-03-01");
    const view = (date = day) => getMaintenanceView(repos, id, date)!;
    expect(getStudyCycleView(repos, id, day)?.intensive?.assessment).toMatchObject({ ready: true, canReduce: false });
    expect(view()).toMatchObject({ overdue: 1, canReduce: false, days: 3 });
    expect(check(day, { outcome: "missed" }).ok).toBe(true);
    expect(view()).toMatchObject({ overdue: 0, canReduce: false, days: 3 });
    const cmd = { action: "complete", kind: view().todayTask!.kind, minutes: 25, note: "否定词不是重音" };
    expect(saveMaintenance(repos, id, day, cycle.id, day, cmd).ok).toBe(true);
    expect(saveMaintenance(repos, id, day, cycle.id, day, cmd).ok).toBe(false);
    expect(repos.records.getActivity(id, 1, day)).toMatchObject([{ minutes: 25, sessions: 1, tasksCompleted: 1 }]);
    const tomorrow = addDays(day, 1);
    expect(check(tomorrow).ok).toBe(true);
    expect(view(tomorrow)).toMatchObject({ canReduce: true, days: 2, minutes: 30 });
    expect(repos.studyCycles.getLatest(id)?.endOn).toBe(end);
  });

  it("开学周三先复习达到减量条件，已开始的今日专项仍能按原安排保存", () => {
    using db = createTestDb();
    const { id, repos, write, check, score, cycle } = setup(db);
    write("2027-02-26");
    repos.studyCycles.saveMock(id, score("2027-02-19", "验收 A"));
    repos.studyCycles.saveMock(id, score("2027-02-24", "验收 B"));
    const monday = visit("2027-03-01");
    const session = (day: string) => getMaintenanceView(repos, id, day)!;
    const finish = (day: string, kind: string) => saveMaintenance(repos, id, day, cycle.id, day,
      { action: "complete", kind, minutes: 30, note: "复做后定位到定语" });
    expect(finish(monday, session(monday).todayTask!.kind).ok).toBe(true);
    const wed = visit("2027-03-03");
    const { kind, minutes } = session(wed).todayTask!;
    expect(check(wed).ok).toBe(true);
    expect(session(wed)).toMatchObject({ canReduce: true, todayTask: { kind, minutes } });
    expect(finish(wed, kind).ok).toBe(true);
    expect(session(wed).todayTask).toBeNull();
    expect(session("2027-03-04").slots[0].date >= "2027-03-08").toBe(true);
  });
});
