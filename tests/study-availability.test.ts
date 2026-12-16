import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { openDatabase } from "@/db/client";
import { studyAvailability } from "@/domain/study-availability";
import { settingsPreferencesSchema } from "@/lib/validation";
import { createSqliteRepositories } from "@/repositories/sqlite";

const standard = { weekdayMinutes: 60, weekendMinutes: 90 };

describe("学习休息日", () => {
  it("分别识别常规日、默认周日休息和提前休息", () => {
    expect(studyAvailability("2027-01-02", standard)).toEqual({ minutes: 90, restReason: null });
    expect(studyAvailability("2027-01-03", standard)).toEqual({ minutes: 0, restReason: "weekly-rest" });
    expect(studyAvailability("2027-01-03", { ...standard, weeklyRestDay: null })).toEqual({ minutes: 90, restReason: null });
    expect(studyAvailability("2027-01-06", { ...standard, weeklyRestDay: 3 })).toEqual({ minutes: 0, restReason: "weekly-rest" });
    expect(studyAvailability("2027-01-06", { ...standard, restDates: ["2027-01-06"] })).toEqual({ minutes: 0, restReason: "scheduled-rest" });
    expect(studyAvailability("2027-01-06", { ...standard, weekdayMinutes: 0 })).toEqual({ minutes: 0, restReason: "regular-rest" });
  });

  it("按公历日期保护春节初一，不把相邻日期误标为春节", () => {
    const preferences = { ...standard, weeklyRestDay: null };
    for (const date of ["2026-02-17", "2027-02-06", "2028-01-26"]) {
      expect(studyAvailability(date, preferences)).toEqual({ minutes: 0, restReason: "lunar-new-year" });
    }
    expect(studyAvailability("2027-02-05", preferences)).toEqual({ minutes: 60, restReason: null });
    expect(studyAvailability("2027-02-07", preferences)).toEqual({ minutes: 90, restReason: null });
  });

  it("拒绝不存在的日期并把休息日期去重排序", () => {
    expect(settingsPreferencesSchema.safeParse({ ...standard, restDates: ["2027-02-30"] }).success).toBe(false);
    expect(settingsPreferencesSchema.parse({ ...standard, restDates: ["2027-01-06", "2027-01-05", "2027-01-06"] }))
      .toEqual({ ...standard, restDates: ["2027-01-05", "2027-01-06"] });
  });

  it("升级旧库时保留用户、考试日期和学习计划，新增设置可以持久化", () => {
    const directory = mkdtempSync(join(tmpdir(), "cet6-study-availability-"));
    const path = join(directory, "profile.db");
    try {
      const old = new DatabaseSync(path);
      try {
        old.exec(`
          CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
          INSERT INTO schema_meta VALUES ('schema_version', '10');
          CREATE TABLE learner_profile (
            id TEXT PRIMARY KEY, display_name TEXT NOT NULL, weekday_minutes INTEGER NOT NULL,
            weekend_minutes INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
          );
          INSERT INTO learner_profile VALUES ('learner', '学习者', 60, 90, '2026-12-01', '2026-12-01');
          CREATE TABLE exam_goal (
            id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, exam_name TEXT NOT NULL, exam_date TEXT NOT NULL,
            target_score INTEGER NOT NULL, score_history TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
          );
          INSERT INTO exam_goal VALUES ('goal', 'learner', 'CET-6', '2026-12-12', 500, '[]', '2026-12-01', '2026-12-01');
          CREATE TABLE daily_plan (
            id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, plan_date TEXT NOT NULL, available_minutes INTEGER NOT NULL,
            planned_for_minutes INTEGER NOT NULL, generated_by TEXT NOT NULL, revision_count INTEGER NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT '[]', warnings TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
            UNIQUE(profile_id, plan_date)
          );
          INSERT INTO daily_plan (id, profile_id, plan_date, available_minutes, planned_for_minutes, generated_by, created_at, updated_at)
            VALUES ('plan', 'learner', '2026-12-01', 20, 15, 'manual', '2026-12-01', '2026-12-01');
        `);
      } finally {
        old.close();
      }

      const db = openDatabase(path);
      try {
        const { learner } = createSqliteRepositories(db);
        expect(learner.getProfile()?.preferences).toEqual({ ...standard, weeklyRestDay: 0, restDates: [], examCountdownPaused: false });
        expect(learner.getGoal("learner")?.examDate).toBe("2026-12-12");
        expect(db.prepare("SELECT available_minutes, today_minutes_override FROM daily_plan WHERE id = 'plan'").get())
          .toEqual({ available_minutes: 20, today_minutes_override: null });

        const restDates = ["2027-01-02"];
        learner.updatePreferences("learner", { ...standard, weeklyRestDay: null, restDates, examCountdownPaused: true });
        const changed = learner.updatePreferences("learner", { weekdayMinutes: 50, weekendMinutes: 75 });
        expect(changed.preferences).toEqual({ weekdayMinutes: 50, weekendMinutes: 75, weeklyRestDay: null, restDates, examCountdownPaused: true });
        expect(learner.getGoal("learner")?.examDate).toBe("2026-12-12");
      } finally {
        db.close();
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
