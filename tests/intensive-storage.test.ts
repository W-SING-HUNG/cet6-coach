import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { createTestDb, openDatabase, resetDb } from "@/db/client";
import { SCHEMA_SQL, SCHEMA_VERSION } from "@/db/schema";
import type { FullMockResult } from "@/domain/models";
import { createSqliteRepositories } from "@/repositories/sqlite";

const dates = { startOn: "2027-01-18", endOn: "2027-02-28" };
const intensive = { ...dates, intensiveMinutes: 180, phaseLengths: [7, 14, 7, 14] };

function setup(db: DatabaseSync) {
  const { learner, studyCycles } = createSqliteRepositories(db);
  for (const id of ["one", "two"]) {
    learner.saveProfile(id, {
      displayName: id, preferences: { weekdayMinutes: 45, weekendMinutes: 75 },
      examName: "CET-6", examDate: "2027-06-01", targetScore: 500,
    });
  }
  return studyCycles;
}

function mock(cycleId: string): FullMockResult {
  return {
    cycleId, date: dates.endOn, paper: "测试卷 A", elapsedMinutes: 130,
    listening: 20, reading: 24, fresh: true, strict: true, writingPassed: false, translationPassed: false,
  };
}

describe("强化轮次的单日时间预设", () => {
  it("从 v13 升级，保留模考与今日安排，重启可读取预设且没有提前生成任务", () => {
    const dir = mkdtempSync(join(tmpdir(), "cet6-day-override-"));
    const file = join(dir, "v13.db");
    try {
      const start = SCHEMA_SQL.indexOf("CREATE TABLE IF NOT EXISTS study_cycle_day_override");
      expect(start).toBeGreaterThan(0);
      let cycleId: string;
      {
        using db = new DatabaseSync(file);
        db.exec(SCHEMA_SQL.slice(0, start));
        db.exec("INSERT INTO schema_meta VALUES ('schema_version', '13')");
        const cycles = setup(db);
        cycleId = cycles.create("one", intensive).id;
        cycles.saveMock("one", { ...mock(cycleId), date: dates.startOn });
        createSqliteRepositories(db).plan.savePlan("one", {
          date: dates.startOn, availableMinutes: 150, todayMinutesOverride: 150, plannedForMinutes: 0,
          generatedBy: "deterministic_planner", notes: [], warnings: [], tasks: [],
        });
      }
      {
        using db = openDatabase(file);
        const { studyCycles } = createSqliteRepositories(db);
        expect(db.prepare("SELECT value FROM schema_meta WHERE key = 'schema_version'").get())
          .toEqual({ value: String(SCHEMA_VERSION) });
        expect(studyCycles.listDayOverrides("one", cycleId)).toEqual([]);
        studyCycles.setDayOverride("one", cycleId, dates.endOn, 600);
        studyCycles.setDayOverride("one", cycleId, "2027-02-01", 90);
        studyCycles.setDayOverride("one", cycleId, "2027-02-01", 0);
      }
      using db = openDatabase(file);
      const { studyCycles } = createSqliteRepositories(db);
      expect(studyCycles.listDayOverrides("one", cycleId)).toEqual([
        { date: "2027-02-01", minutes: 0 }, { date: dates.endOn, minutes: 600 },
      ]);
      expect(studyCycles.listMocks("one")).toEqual([{ ...mock(cycleId), date: dates.startOn }]);
      expect(studyCycles.listDailyBudgets("one", dates.startOn, dates.endOn))
        .toEqual([{ date: dates.startOn, availableMinutes: 150, todayMinutesOverride: 150 }]);
      expect(db.prepare("SELECT * FROM study_task").all()).toEqual([]);
      resetDb(db);
      expect(db.prepare("SELECT * FROM study_cycle_day_override").all()).toEqual([]);
      expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("拒绝无效分钟数、越界日期、普通计划和其他人的写入或删除，允许恢复常规安排", () => {
    using db = createTestDb();
    const cycles = setup(db);
    const { id } = cycles.create("one", intensive);
    const ordinary = cycles.create("two", dates);
    const date = dates.startOn;
    cycles.setDayOverride("one", id, date, 130);
    for (const minutes of [-1, 0.25, 601, Number.NaN, Infinity]) {
      expect(() => cycles.setDayOverride("one", id, date, minutes)).toThrow(RangeError);
    }
    for (const minutes of [0, 120, null]) {
      for (const invalid of ["2027-01-17", "2027-01-32", "2027-03-01", ""]) {
        expect(() => cycles.setDayOverride("one", id, invalid, minutes)).toThrow();
      }
      expect(() => cycles.setDayOverride("two", id, date, minutes)).toThrow();
      expect(() => cycles.setDayOverride("two", ordinary.id, date, minutes)).toThrow();
    }
    expect(cycles.listDayOverrides("two", id)).toEqual([]);
    expect(cycles.listDayOverrides("one", id)).toEqual([{ date, minutes: 130 }]);
    cycles.setDayOverride("one", id, date, null);
    cycles.setDayOverride("one", id, date, null);
    expect(cycles.listDayOverrides("one", id)).toEqual([]);
  });

  it("缩期时只撤销截去的预设，旧轮次的预设和迟到的请求不能影响新一轮", () => {
    using db = createTestDb();
    const cycles = setup(db);
    const first = cycles.create("one", intensive);
    const date = "2027-02-22";
    cycles.setDayOverride("one", first.id, date, 60);
    cycles.setDayOverride("one", first.id, dates.endOn, 0);
    cycles.shorten("one", date, [7, 14, 7, 8]);
    expect(cycles.listDayOverrides("one", first.id)).toEqual([{ date, minutes: 60 }]);
    expect(() => cycles.setDayOverride("one", first.id, dates.endOn, 30)).toThrow();
    const next = cycles.create("one", { ...intensive, startOn: "2027-02-23", endOn: "2027-04-05" });
    expect(cycles.listDayOverrides("one", next.id)).toEqual([]);
    cycles.setDayOverride("one", next.id, dates.endOn, 135);
    for (const minutes of [0, null]) {
      expect(() => cycles.setDayOverride("one", first.id, date, minutes)).toThrow();
    }
    expect(cycles.listDayOverrides("one", next.id)).toEqual([{ date: dates.endOn, minutes: 135 }]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM study_cycle_day_override").get()).toEqual({ n: 2 });
  });

  it("预设和缩期能跟随外层事务整体回滚", () => {
    using db = createTestDb();
    const cycles = setup(db);
    const { id } = cycles.create("one", intensive);
    cycles.setDayOverride("one", id, dates.endOn, 30);
    expect(() => createSqliteRepositories(db).transaction(() => {
      cycles.setDayOverride("one", id, dates.startOn, 75);
      cycles.shorten("one", "2027-02-22", [7, 14, 7, 8]);
      cycles.setDayOverride("one", id, dates.endOn, 60);
    })).toThrow(/本轮强化/);
    expect(cycles.getLatest("one")).toMatchObject(intensive);
    expect(cycles.listDayOverrides("one", id)).toEqual([{ date: dates.endOn, minutes: 30 }]);
  });
});

describe("寒假强化记录与普通计划分开保存", () => {
  it("v12 数据升级后保留普通计划和原有偏好，强化计划和成绩可重启读取", () => {
    const dir = mkdtempSync(join(tmpdir(), "cet6-intensive-"));
    const file = join(dir, "v12.db");
    try {
      const start = SCHEMA_SQL.indexOf("CREATE TABLE IF NOT EXISTS study_cycle_intensive");
      expect(start).toBeGreaterThan(0);
      {
        using seed = new DatabaseSync(file);
        seed.exec(SCHEMA_SQL.slice(0, start));
        seed.exec("INSERT INTO schema_meta VALUES ('schema_version', '12')");
        setup(seed);
        seed.exec("INSERT INTO study_cycle(id, profile_id, start_on, end_on, created_at) VALUES ('old','one','2026-12-01','2026-12-28','2026-12-01')");
      }
      let expected: FullMockResult;
      {
        using db = openDatabase(file);
        const { learner, studyCycles } = createSqliteRepositories(db);
        expect(db.prepare("SELECT value FROM schema_meta WHERE key = 'schema_version'").get()).toEqual({ value: String(SCHEMA_VERSION) });
        expect(studyCycles.getLatest("one")).toMatchObject({ id: "old", intensiveMinutes: null });
        const cycle = studyCycles.create("one", intensive);
        expected = mock(cycle.id);
        studyCycles.saveMock("one", expected);
        expect(learner.getProfile()?.preferences).toMatchObject({ weekdayMinutes: 45, weekendMinutes: 75 });
      }
      using db = openDatabase(file);
      const { studyCycles } = createSqliteRepositories(db);
      expect(studyCycles.getLatest("one")).toMatchObject(intensive);
      expect(studyCycles.listMocks("one")).toEqual([expected]);
      resetDb(db);
      expect(studyCycles.getLatest("one")).toBeNull();
      expect(studyCycles.listMocks("one")).toEqual([]);
      expect(db.prepare("SELECT * FROM study_cycle_intensive").all()).toEqual([]);
      expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("强化时间须在 60 至 300 分钟之间，非法输入不创建半轮计划", () => {
    using db = createTestDb();
    const cycles = setup(db);
    for (const intensiveMinutes of [0, 59, 60.5, 301, Number.NaN, Infinity]) {
      expect(() => cycles.create("one", { ...dates, intensiveMinutes })).toThrow(/强化计划/);
      expect(cycles.getLatest("one")).toBeNull();
    }
    expect(cycles.create("one", { ...dates, intensiveMinutes: 60 }).intensiveMinutes).toBe(60);
    expect(cycles.create("two", { ...dates, intensiveMinutes: 300 }).intensiveMinutes).toBe(300);
  });

  it("仅允许本人的强化周期，日期真实且在起止日之间，读取按日期升序", () => {
    using db = createTestDb();
    const cycles = setup(db);
    const ordinary = cycles.create("two", dates);
    expect(() => cycles.saveMock("two", mock(ordinary.id))).toThrow();
    const last = mock(cycles.create("one", intensive).id);
    expect(() => cycles.saveMock("two", last)).toThrow();
    for (const date of ["2027-01-17", "2027-03-01", "2027-01-32", "2027-01-22T12:10:00Z"]) {
      expect(() => cycles.saveMock("one", { ...last, date })).toThrow();
    }
    const first = { ...last, date: dates.startOn, paper: "测试卷 B", listening: 0, reading: 0, elapsedMinutes: 1 };
    cycles.saveMock("one", last);
    cycles.saveMock("one", first);
    const corrected = { ...last, listening: 25, reading: 30, elapsedMinutes: 360, writingPassed: true };
    cycles.saveMock("one", corrected);
    expect(cycles.listMocks("one")).toEqual([first, corrected]);
    expect(cycles.listMocks("two")).toEqual([]);
  });

  it("拒绝非整数、超界分数及空白卷名，保留更正前的记录", () => {
    using db = createTestDb();
    const cycles = setup(db);
    const original = mock(cycles.create("one", intensive).id);
    cycles.saveMock("one", original);
    for (const change of [
      { listening: -1 }, { listening: 26 }, { listening: 20.5 }, { reading: -1 }, { reading: 31 },
      { reading: 20.5 }, { elapsedMinutes: 0 }, { elapsedMinutes: 361 }, { elapsedMinutes: 90.5 },
      { paper: "　 " }, { paper: "纸".repeat(81) }, { fresh: "false" as unknown as boolean },
    ]) {
      expect(() => cycles.saveMock("one", { ...original, ...change })).toThrow();
    }
    expect(cycles.listMocks("one")).toEqual([original]);
  });

  it("同一人不能跨天或跨轮重复记录同一卷，也不能更正为已用卷；不同人的记录互不干扰", () => {
    using db = createTestDb();
    const cycles = setup(db);
    const original = mock(cycles.create("one", intensive).id);
    cycles.saveMock("one", original);
    const alias = "测 试　卷ａ";
    const early = { ...original, date: dates.startOn, paper: "测试卷 B" };
    expect(() => cycles.saveMock("one", { ...original, paper: "测试卷 C" })).toThrow();
    expect(() => cycles.saveMock("one", { ...early, paper: alias })).toThrow();
    cycles.saveMock("one", early);
    expect(() => cycles.saveMock("one", { ...early, paper: alias })).toThrow();
    const another = cycles.create("one", { ...intensive, startOn: "2027-03-01", endOn: "2027-04-11" });
    expect(() => cycles.saveMock("one", { ...original, cycleId: another.id, date: another.startOn, paper: alias })).toThrow();
    const other = mock(cycles.create("two", intensive).id);
    cycles.saveMock("two", other);
    expect(cycles.listMocks("one")).toEqual([early, original]);
    expect(cycles.listMocks("two")).toEqual([other]);
  });

  it("更正用时仅同步本人同日已完成整卷的训练记录，其他任务或其他学习者不受影响", () => {
    using db = createTestDb();
    const cycles = setup(db);
    const original = mock(cycles.create("one", intensive).id);
    const { plan, records } = createSqliteRepositories(db);
    for (const [profileId, date] of [["one", dates.startOn], ["one", dates.endOn], ["two", dates.endOn]]) {
      const daily = plan.savePlan(profileId, {
        date, availableMinutes: 180, plannedForMinutes: 150, generatedBy: "deterministic_planner", notes: [], warnings: [],
        tasks: ["mock", "correction"].map((contentId, order) => ({
          kind: "guided_drill", skill: "reading", priority: "core", title: contentId, rationale: "",
          estimatedMinutes: order ? 20 : 130, contentRef: { contentType: "guided_drill", contentId }, status: "pending", order,
        })),
      });
      for (const task of daily.tasks) {
        const time = date + "T12:00:00.000Z";
        plan.completeTask(task.id, time);
        records.saveSession({
          profileId, taskId: task.id, kind: task.kind, skill: task.skill, startedAt: time, finishedAt: time,
          durationMinutes: task.estimatedMinutes, totalCount: 0, correctCount: 0, score: 0, feedbackSummary: "",
        });
      }
    }
    cycles.saveMock("one", original);
    cycles.saveMock("one", { ...original, paper: "测试卷 Ａ", elapsedMinutes: 125 });
    const rows = db.prepare("SELECT duration_minutes FROM study_session ORDER BY rowid").all();
    expect(rows.map((row) => row.duration_minutes)).toEqual([130, 20, 125, 20, 130, 20]);
  });

  it("提前截止保留原成绩，后续轮次即使日历重叠也不能覆盖它", () => {
    using db = createTestDb();
    const cycles = setup(db);
    const original = mock(cycles.create("one", intensive).id);
    cycles.saveMock("one", original);
    cycles.shorten("one", "2027-02-22", [7, 14, 7, 8]);
    expect(cycles.getLatest("one")?.intensiveMinutes).toBe(180);
    expect(() => cycles.saveMock("one", { ...original, listening: 2 })).toThrow();
    const next = cycles.create("one", { ...intensive, startOn: "2027-02-23", endOn: "2027-04-05" });
    expect(() => cycles.saveMock("one", { ...original, cycleId: next.id, paper: "测试卷 B" })).toThrow();
    expect(cycles.listMocks("one")).toEqual([original]);
  });
});
