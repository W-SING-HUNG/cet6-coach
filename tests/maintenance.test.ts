import { describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/client";
import type { FullMockResult, MaintenancePreferences } from "@/domain/models";
import { addDays, weekdayOf } from "@/lib/date";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { getMaintenanceView, saveMaintenance } from "@/services/maintenance";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";

const today = "2027-03-01";
const settings: MaintenancePreferences = { paused: false, days: null, minutes: null, mockDate: null };

function setup(db: ReturnType<typeof createTestDb>, options: { examDate?: string; minutes?: number; endOn?: string } = {}) {
  const repos = createSqliteRepositories(db);
  const result = completeOnboarding(repos, {
    ...DEFAULT_ONBOARDING, targetScore: 600, weekdayMinutes: options.minutes ?? 60,
    examCountdownPaused: !options.examDate, examDate: options.examDate ?? DEFAULT_ONBOARDING.examDate,
  });
  if (!result.ok) throw new Error(result.error);
  const id = result.profile.id;
  const cycle = repos.studyCycles.create(id, {
    startOn: "2027-01-18", endOn: options.endOn ?? "2027-02-28", intensiveMinutes: 180,
  });
  const record: FullMockResult = {
    cycleId: cycle.id, date: today, paper: "C 卷", listening: 23, reading: 27, elapsedMinutes: 130,
    writingPassed: true, translationPassed: true, fresh: true, strict: true,
  };
  function winter(changes: Partial<FullMockResult> = {}) {
    repos.studyCycles.saveMock(id, { ...record, date: "2027-02-19", paper: "A 卷" });
    repos.studyCycles.saveMock(id, { ...record, date: "2027-02-24", paper: "B 卷", ...changes });
  }
  const view = (date = today) => getMaintenanceView(repos, id, date)!;
  const save = (value: unknown, date = today) => saveMaintenance(repos, id, date, cycle.id, date, value);
  const prefs = (changes: Partial<MaintenancePreferences>, expected = settings) =>
    save({ action: "settings", expected, preferences: { ...settings, ...changes } });
  return { id, repos, cycle, record, winter, view, save, prefs };
}

describe("开学后的维持计划", () => {
  it("强化结束次日起单列，两份达标后试行减量，28 天后失效", () => {
    using db = createTestDb();
    const { winter, view } = setup(db);
    expect(view("2027-02-28")).toBeNull();
    expect(view()).toMatchObject({ days: 3, minutes: 45, canReduce: false });
    winter();
    expect(view()).toMatchObject({ days: 2, minutes: 30, canReduce: true, mockDue: "2027-03-24" });
    expect(view().slots.map(slot => slot.kind)).toEqual(["listening", "writing", "reading", "translation"]);
    expect(view("2027-03-24")).toMatchObject({ days: 3, minutes: 45, canReduce: false });
  });

  it("旧轮逾期笔记会拦住减量，记录专项不会替用户消掉复习", () => {
    using db = createTestDb();
    const { repos, view, save, winter } = setup(db);
    winter();
    vi.spyOn(repos.records, "listGuidedNotes").mockReturnValue([{
      taskId: "older", title: "旧轮练习", date: "2026-12-14", note: "错过了转折", contentId: "listening",
    }]);
    expect(view()).toMatchObject({ overdue: 1, canReduce: false, days: 3, minutes: 45 });
    expect(view().todayTask?.instructions).toContain("复习页");
    const command = { action: "complete", kind: "listening", minutes: 20, note: "没听清楚否定词" };
    expect(save({ ...command, note: "..." }).ok).toBe(false);
    expect(save(command).ok).toBe(true);
    expect(save(command).ok).toBe(false);
    expect(view()).toMatchObject({ overdue: 1, todayTask: null, doneToday: { minutes: 20, note: command.note } });
  });

  it("休息记录保留，次日不重复叠加，每次限于学习日可用分钟，暂停可恢复", () => {
    using db = createTestDb();
    const { id, cycle, prefs, view, save } = setup(db, { minutes: 20 });
    expect(view().todayTask?.minutes).toBe(20);
    expect(save({ action: "rest", kind: "listening" }).ok).toBe(true);
    expect(getMaintenanceView(createSqliteRepositories(db), id, today)?.doneToday).toMatchObject({ kind: "rest", minutes: 0 });
    expect(view().slots[0]).toMatchObject({ date: "2027-03-02", kind: "listening", minutes: 20 });
    expect(view().slots.every(slot => weekdayOf(slot.date) !== 0)).toBe(true);
    expect(prefs({ paused: true }).ok).toBe(true);
    expect(view().slots).toEqual([]);
    expect(prefs({ minutes: 15 }).ok).toBe(false);
    expect(prefs({ minutes: 15, days: 4 }, view().preferences).ok).toBe(true);
    expect(view().slots[0].minutes).toBe(15);
    expect(saveMaintenance(createSqliteRepositories(db), id, "2027-03-02", cycle.id, today,
      { action: "rest", kind: "listening" }).ok).toBe(false);
  });

  it("排课与预约均尊重春节、固定休息日和考试日，考试当天停止", () => {
    using db = createTestDb();
    const { view, save } = setup(db, { endOn: "2027-02-05", examDate: "2027-02-12", minutes: 180 });
    const first = "2027-02-06";
    for (const date of [first, "2027-02-07", "2027-02-12"]) {
      expect(save({ action: "settings", expected: settings, preferences: { ...settings, mockDate: date } }, first).ok).toBe(false);
    }
    expect(view(first).slots[0]).toMatchObject({ date: "2027-02-08", kind: "mock", minutes: 130 });
    expect(view(first).slots.every(slot => slot.date < "2027-02-12")).toBe(true);
    expect(view("2027-02-12")).toMatchObject({ ended: true, slots: [], nextMockOn: null });
  });

  it("不在短日自动塞卷，手动预约后保护冬季原卷、纸质分项与同日期订正", () => {
    using db = createTestDb();
    const { id, repos, record, winter, view, prefs, save } = setup(db);
    winter();
    expect(view().nextMockOn).toBeNull();
    expect(prefs({ mockDate: addDays(today, 91) }).ok).toBe(false);
    expect(prefs({ mockDate: today }).ok).toBe(true);
    expect(view().todayTask).toMatchObject({ kind: "mock", minutes: 130 });
    expect(save({ action: "complete", kind: "mock", minutes: 130, note: "不能跳过成绩" }).ok).toBe(false);
    expect(save({ action: "mock", score: { ...record, paper: "ｂ\u200b卷" } }).ok).toBe(false);
    vi.spyOn(repos.records, "listGuidedNotes").mockReturnValue([{
      taskId: "paper", title: "听力", date: "2027-02-05", note: "练习笔记", contentId: "listening",
      paperPractice: { paper: "D 卷", question: "1", skill: "listening", result: "correct" },
    }]);
    expect(save({ action: "mock", score: { ...record, paper: "ｄ卷" } }).ok).toBe(false);
    const pending = { ...record, writingPassed: false };
    expect(save({ action: "mock", score: pending }).ok).toBe(true);
    expect(view()).toMatchObject({ mockDue: null, waiting: [{ date: today, winter: false }], canReduce: false });
    expect(prefs({ mockDate: "2027-03-04" }, view().preferences).ok).toBe(false);
    expect(save({ action: "mock", score: record }).ok).toBe(false);
    expect(save({ action: "mock", score: record, prior: pending }, "2027-03-02").ok).toBe(true);
    expect(save({ action: "mock", score: pending, prior: pending }, "2027-03-02").ok).toBe(false);
    expect(view().waiting).toEqual([]);
    expect(view().logs).toHaveLength(1);
    expect(repos.studyCycles.listMocks(id)).toHaveLength(2);
  });

  it("寒假待批时保留新卷，明确未通过后才自动安排复测", () => {
    using db = createTestDb();
    const { id, repos, winter, view } = setup(db, { minutes: 180 });
    winter({ translationPassed: false });
    expect(view()).toMatchObject({ waiting: [{ winter: true }], nextMockOn: null, mockDue: null });
    const prior = repos.studyCycles.listMocks(id)[1];
    repos.studyCycles.saveMock(id, { ...prior, reviewFailed: true });
    expect(view()).toMatchObject({ waiting: [], canReduce: false });
    expect(view("2027-03-15").todayTask?.kind).toBe("mock");
  });
});
