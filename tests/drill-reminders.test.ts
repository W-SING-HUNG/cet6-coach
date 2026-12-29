import { getRecallSummary, newNoteLimit, getReviewLibrary } from "@/services/drill-reminders";
import { promoteJournalNote, submitNoteCheck } from "@/services/note-review";
import { paperSeenInDrills } from "@/services/paper-practice";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/client";
import { addDays } from "@/lib/date";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { drillReminders, submitGuidedDrill } from "@/services/guided-drill";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { ensurePlan, setAvailableMinutes } from "@/services/plan";
import { getReviewQueue } from "@/services/review-queue";
import { submitTask } from "@/services/practice";

const startOn = "2027-01-18";
const endOn = "2027-02-28";

function visit(date: string) {
  vi.setSystemTime(new Date(`${date}T08:00:00`));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  visit(startOn);
});
afterEach(() => vi.useRealTimers());

function setup(db: ReturnType<typeof createTestDb>) {
  const repos = createSqliteRepositories(db);
  const onboarded = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, examCountdownPaused: true });
  if (!onboarded.ok) throw new Error(onboarded.error);
  const profileId = onboarded.profile.id;
  repos.studyCycles.create(profileId, { startOn, endOn, intensiveMinutes: 180 });
  function day(date: string, minutes = 60) {
    visit(date);
    const result = setAvailableMinutes(repos, profileId, minutes, date);
    if (!result.ok) throw new Error(result.error);
    return result.plan.tasks;
  }
  function save(taskId: string, recalledTaskIds?: string[]) {
    return submitGuidedDrill(repos, profileId, {
      taskId, recalledTaskIds, reviewIntent: "pin", elapsedMinutes: 5, reflection: "漏听了转折词", nextStep: "标注前后态度变化",
    });
  }
  function write(date: string, count = 1) {
    const tasks = day(date).filter((task) => task.contentRef?.contentId !== "recall").slice(0, count);
    expect(tasks).toHaveLength(count);
    for (const task of tasks) expect(save(task.id)).toEqual({ ok: true });
    return tasks.map((task) => task.id);
  }
  const notes = (date: string) => drillReminders(repos, profileId, date);
  const recall = (date: string) => day(date).find((task) => task.contentRef?.contentId === "recall")!.id;
  return { repos, profileId, day, save, write, notes, recall };
}

describe("寒假闭卷回忆按实际核对进度补排", () => {
  it("按时完成后只在第 1、3、7 天出现，每次核对只推进一轮", () => {
    using db = createTestDb();
    const { notes, write, save, recall } = setup(db);
    const [id] = write(startOn);
    expect(notes(startOn)).toEqual([]);
    for (const [index, gap] of [1, 3, 7].entries()) {
      const date = addDays(startOn, gap);
      expect(notes(date)).toMatchObject([{ id, round: index + 1, overdue: false }]);
      const taskId = recall(date);
      expect(save(taskId, [id])).toEqual({ ok: true });
      expect(save(taskId, [id]).ok).toBe(false);
      expect(notes(date)).toEqual([]);
      expect(notes(addDays(date, 1))).toEqual([]);
    }
    expect(notes(endOn)).toEqual([]);
  });

  it("除夕到初二全休，复工短日兼有阅读复习。只核对第一条，另一条继续补练", async () => {
    using db = createTestDb();
    const { repos, profileId, write, day, notes, save } = setup(db);
    const [first, second] = write("2027-02-04", 2);
    const { previews } = getReviewQueue(repos, profileId, "2027-02-04");
    expect(previews["2027-02-05"].mode).toBe("rest");
    expect(previews["2027-02-06"].mode).toBe("locked");
    expect(previews["2027-02-07"].mode).toBe("rest");
    expect(previews["2027-02-08"].mode).toBe("available");
    expect(repos.plan.getPlan(profileId, "2027-02-06")).toBeNull();
    for (const date of ["2027-02-05", "2027-02-06", "2027-02-07"]) {
      visit(date);
      expect(ensurePlan(repos, profileId, date).tasks).toEqual([]);
    }
    const date = "2027-02-08";
    const item = repos.review.upsert({
      profileId, contentItemId: "review-item", contentRef: { contentType: "vocabulary_set", contentId: "words" },
      skill: "reading", prompt: "回忆词义", dueOn: date, stability: 0, difficulty: 0, reps: 0, lapses: 1, lastReviewedOn: null,
    });
    const tasks = day(date);
    const review = tasks.find((task) => task.kind === "review")!;
    const recall = tasks.find((task) => task.contentRef?.contentId === "recall")!;
    const queue = getReviewQueue(repos, profileId, date);
    expect(queue.schedule.days[0]).toMatchObject({ notes: 2, exercises: 1, total: 3 });
    expect(queue.schedule.overdue).toBe(0);
    expect(queue.recall?.id).toBe(recall.id);
    expect(queue.reminders.map(note => note.id)).toEqual([first, second]);
    expect(queue.deck?.id).toBe(review.id);
    expect([...queue.assigned]).toEqual([item.id]);
    expect(tasks.reduce((sum, task) => sum + task.estimatedMinutes, 0)).toBeLessThanOrEqual(60);
    expect((await submitTask(repos, profileId, { taskId: review.id, reviewedItemIds: [item.id] })).ok).toBe(true);
    expect(notes(date)).toMatchObject([{ id: first, round: 1, overdue: false }, { id: second, round: 1, overdue: false }]);
    expect(save(recall.id, [first])).toEqual({ ok: true });
    const after = getReviewQueue(repos, profileId, date);
    expect(after.schedule.days[0]).toMatchObject({ notes: 1, exercises: 0, total: 1 });
    expect(after.recall).toBeUndefined();
    expect(after.deck).toBeUndefined();
    expect(after.assigned.size).toBe(0);
    expect(day(date, 90).filter((task) => task.contentRef?.contentId === "recall")).toMatchObject([
      { status: "completed", contentRef: { recalledTaskIds: [first] } },
    ]);
    expect(drillReminders(createSqliteRepositories(db), profileId, "2027-02-09")).toMatchObject([{ id: second }]);
    expect(notes("2027-02-10")).toMatchObject([
      { id: second, round: 1, overdue: true }, { id: first, round: 2, overdue: false },
    ]);
  });

  it("漏过一周也只补一轮，空列表、非法或重复勾选不会给笔记记进度", () => {
    using db = createTestDb();
    const { write, notes, save, recall, day } = setup(db);
    const [id] = write(startOn);
    const taskId = recall("2027-02-01");
    expect(save(taskId, ["other"]).ok).toBe(false);
    expect(save(taskId, [id, id]).ok).toBe(false);
    expect(save(taskId)).toEqual({ ok: true });
    expect(notes("2027-02-02")).toMatchObject([{ id, round: 1, overdue: true }]);
    expect(save(recall("2027-02-02"), [id])).toEqual({ ok: true });
    const other = day("2027-02-03").find((task) => task.contentRef?.contentId !== "recall")!;
    expect(save(other.id, [id]).ok).toBe(false);
    expect(notes("2027-02-03")).toEqual([]);
    expect(notes("2027-02-04")).toMatchObject([{ id, round: 2 }]);
    expect(notes(addDays(endOn, 1))).toEqual([]);
  });

  it("写入中断时核对结果随练习一同回滚，重试成功后不重复提醒", () => {
    using db = createTestDb();
    const { repos, write, notes, save, recall } = setup(db);
    const [id] = write(startOn);
    const taskId = recall("2027-01-19");
    vi.spyOn(repos.records, "saveSession").mockImplementationOnce(() => { throw new Error("写入中断"); });
    expect(() => save(taskId, [id])).toThrow("写入中断");
    expect(repos.plan.getTask(taskId)?.contentRef?.recalledTaskIds).toBeUndefined();
    expect(notes("2027-01-19")).toMatchObject([{ id, round: 1 }]);
    expect(save(taskId, [id])).toEqual({ ok: true });
    expect(notes("2027-01-20")).toEqual([]);
  });

  it("旧版闭卷记录没有逐条勾选信息，只承接旧版当天展示的笔记", () => {
    using db = createTestDb();
    const { repos, profileId, write, notes, recall } = setup(db);
    const [late] = write(startOn);
    const [onTime] = write("2027-01-19");
    const taskId = recall("2027-01-20");
    const finishedAt = new Date().toISOString();
    repos.plan.completeTask(taskId, finishedAt);
    repos.records.saveSession({
      profileId, taskId, kind: "guided_drill", skill: "reading", startedAt: finishedAt, finishedAt,
      durationMinutes: 10, correctCount: 0, totalCount: 0, score: 0, feedbackSummary: "旧版回忆练习",
    });
    expect(notes("2027-01-21")).toMatchObject([{ id: late, round: 1, overdue: true }]);
    expect(notes("2027-01-22")).toMatchObject([{ id: late, round: 1 }, { id: onTime, round: 2 }]);
  });

  it("积压超过一批时先排最早到期的笔记，下一批不丢失", () => {
    using db = createTestDb();
    const { write, notes, recall, save } = setup(db);
    const ids = ["2027-01-18", "2027-01-19", "2027-01-20", "2027-01-21", "2027-01-22", "2027-01-23"]
      .flatMap((day) => write(day, 3));
    expect(notes("2027-02-01").map((item) => item.id)).toEqual(ids.slice(0, 15));
    const taskId = recall("2027-02-01");
    expect(save(taskId, [ids[15]]).ok).toBe(false);
    expect(save(taskId, ids.slice(0, 15))).toEqual({ ok: true });
    expect(notes("2027-02-02").map((item) => item.id)).toEqual(ids.slice(15));
  });

  it("同一天只挑两条重点，首答正确和仅存档的记录可找回，手动加入后次日才开始", () => {
    using db = createTestDb();
    const { repos, profileId, day, notes } = setup(db);
    const date = "2027-01-19";
    const tasks = day(date, 120).filter(t => t.contentRef?.contentId !== "recall");
    expect(tasks.length).toBeGreaterThanOrEqual(4);
    for (const [i, task] of tasks.entries()) {
      const result = (["correct", "unsure", "wrong"] as const)[i];
      expect(submitGuidedDrill(repos, profileId, {
        taskId: task.id, elapsedMinutes: 5, reflection: "主语看错了", nextStep: "核对主语",
        ...(i === 3 ? { reviewIntent: "journal" } : {}),
        ...(result ? { paperPractice: { paper: "练习 A", question: String(i + 1), skill: task.skill, result } } : {}),
      }).ok).toBe(true);
    }
    const tomorrow = "2027-01-20";
    expect(notes(tomorrow).map(n => n.id).sort()).toEqual([tasks[1].id, tasks[2].id].sort());
    expect(getRecallSummary(repos, profileId, date)).toMatchObject({ total: 2, archived: tasks.length - 2, complete: 0 });
    expect(paperSeenInDrills(repos, profileId, "练习 A", date)).toBe(true);
    visit(tomorrow);
    const taskId = tasks[0].id;
    expect(submitNoteCheck(repos, profileId, { taskId, date: tomorrow, dueOn: null, outcome: "recalled" }).ok).toBe(false);
    expect(promoteJournalNote(repos, profileId, taskId, date)).toBe(false);
    expect(promoteJournalNote(repos, profileId, taskId, tomorrow)).toBe(true);
    expect(promoteJournalNote(repos, profileId, taskId, tomorrow)).toBe(false);
    expect(notes(tomorrow)).toHaveLength(2);
    const saved = getReviewLibrary(createSqliteRepositories(db), profileId, "2027-01-21");
    expect(saved.find(item => item.id === taskId)).toMatchObject({ dueOn: "2027-01-21", round: 1, complete: false });
    expect(saved.find(item => item.id === tasks[3].id)?.journal).toBe(true);
  });

  it("手选的重点都保留，积压时减少自动加入量并暂停添加", () => {
    using db = createTestDb();
    const { repos, profileId, write, notes } = setup(db);
    for (let i = 0; i < 4; i++) {
      write(addDays(startOn, i), 3);
      expect(newNoteLimit(repos, profileId, addDays(startOn, i + 1))).toBe([2, 2, 1, 0][i]);
    }
    expect(notes("2027-01-22")).toHaveLength(12);
  });

  it("固定周日休息不记作漏做，周一没做周二才逾期", () => {
    using db = createTestDb();
    const { write, notes } = setup(db);
    write("2027-01-23");
    expect(notes("2027-01-25")).toMatchObject([{ overdue: false }]);
    expect(notes("2027-01-26")).toMatchObject([{ overdue: true }]);
  });

  it("连续三个核对日只复习一条，积压到两批时暂停自动加题，保留原轮次", () => {
    using db = createTestDb();
    const { repos, profileId, write, notes, save, recall } = setup(db);
    write(startOn, 3);
    for (let i = 1; i <= 3; i++) {
      const date = addDays(startOn, i);
      const tasks = write(date, 1);
      expect(save(recall(date), [notes(date)[0].id]).ok).toBe(true);
      expect(tasks).toHaveLength(1);
    }
    const next = "2027-01-22";
    expect(notes(next).length).toBeGreaterThanOrEqual(3);
    expect(newNoteLimit(repos, profileId, next)).toBe(1);
    write(next, 2);
    expect(notes("2027-01-23").length).toBeGreaterThanOrEqual(6);
    expect(newNoteLimit(repos, profileId, "2027-01-23")).toBe(0);
  });
});
