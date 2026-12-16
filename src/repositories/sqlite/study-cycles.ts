import type { DatabaseSync } from "node:sqlite";
import { transaction } from "@/db/client";
import { normalizeMockPaper } from "@/domain/full-mock";
import type { FullMockResult, MaintenanceLog, MaintenancePreferences, StudyCycle } from "@/domain/models";
import type { ISODate } from "@/domain/types";
import { diffDays, isISODate, nowISO } from "@/lib/date";
import { newId } from "@/lib/id";
import type { StudyCycleRepository } from "../ports";
import { type Row, allRows, firstRow, fromBool, toBool, toInt, toText } from "./support";

function mapMock(row: Row): FullMockResult {
  return {
    cycleId: toText(row.cycle_id),
    date: toText(row.mock_on),
    paper: toText(row.paper),
    elapsedMinutes: toInt(row.elapsed_minutes),
    listening: toInt(row.listening),
    reading: toInt(row.reading),
    fresh: toBool(row.fresh),
    strict: toBool(row.strict),
    writingPassed: toBool(row.writing_passed),
    translationPassed: toBool(row.translation_passed),
    ...(toBool(row.review_failed) ? { reviewFailed: true } : {}),
  };
}

function inRange(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

export class SqliteStudyCycleRepository implements StudyCycleRepository {
  constructor(private readonly db: DatabaseSync) {}

  getLatest(profileId: string): StudyCycle | null {
    const row = firstRow(this.db,
      `SELECT c.*, p.baseline_days, p.targeted_days, p.transfer_days, p.checkpoint_days, i.daily_minutes
       FROM study_cycle c LEFT JOIN study_cycle_phases p ON p.cycle_id = c.id
       LEFT JOIN study_cycle_intensive i ON i.cycle_id = c.id
       WHERE c.profile_id = ? ORDER BY c.sequence DESC LIMIT 1`,
      [profileId],
    );
    if (!row) return null;
    return {
      id: toText(row.id),
      profileId: toText(row.profile_id),
      startOn: toText(row.start_on),
      endOn: toText(row.end_on),
      intensiveMinutes: row.daily_minutes == null ? null : toInt(row.daily_minutes),
      phaseLengths: row.baseline_days == null ? null : [
        toInt(row.baseline_days), toInt(row.targeted_days), toInt(row.transfer_days), toInt(row.checkpoint_days),
      ],
      createdAt: toText(row.created_at),
    };
  }

  private savePhases(id: string, startOn: ISODate, endOn: ISODate, lengths: number[] | null) {
    if (lengths === null) {
      this.db.prepare("DELETE FROM study_cycle_phases WHERE cycle_id = ?").run(id);
      return;
    }
    if (endOn < startOn || lengths.length !== 4 || lengths.some((n) => !Number.isSafeInteger(n) || n < 0) ||
        lengths.reduce((sum, n) => sum + n, 0) !== diffDays(startOn, endOn) + 1) {
      throw new RangeError("阶段天数与学习周期不一致。");
    }
    this.db.prepare(
      `INSERT OR REPLACE INTO study_cycle_phases (cycle_id, baseline_days, targeted_days, transfer_days, checkpoint_days)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(id, ...lengths);
  }

  create(profileId: string, dates: Pick<StudyCycle, "startOn" | "endOn" | "phaseLengths" | "intensiveMinutes">): StudyCycle {
    const { startOn, endOn, phaseLengths = null, intensiveMinutes = null } = dates;
    if (endOn < startOn) throw new Error("学习周期的结束日期不能早于开始日期。");
    if (intensiveMinutes !== null && !inRange(intensiveMinutes, 60, 300)) {
      throw new RangeError("强化计划每天的学习时间须为 60 至 300 的整数分钟。");
    }
    const id = newId();
    const createdAt = nowISO();
    return transaction(this.db, () => {
      // 同一条语句完成重叠检查和写入，避免两次并发提交都创建成功。
      const result = this.db.prepare(
        `INSERT INTO study_cycle (id, profile_id, start_on, end_on, created_at)
         SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (
           SELECT 1 FROM study_cycle WHERE profile_id = ? AND start_on <= end_on
             AND start_on <= ? AND end_on >= ?
         )`,
      ).run(id, profileId, startOn, endOn, createdAt, profileId, endOn, startOn);
      if (!result.changes) throw new Error("学习周期与已有计划重叠，请刷新查看当前计划。");
      if (phaseLengths) this.savePhases(id, startOn, endOn, phaseLengths);
      if (intensiveMinutes !== null) {
        this.db.prepare("INSERT INTO study_cycle_intensive (cycle_id, daily_minutes) VALUES (?, ?)")
          .run(id, intensiveMinutes);
      }
      return { id, profileId, startOn, endOn, phaseLengths, intensiveMinutes, createdAt };
    });
  }

  shorten(profileId: string, endOn: ISODate, phaseLengths: number[] | null = null): void {
    transaction(this.db, () => {
      const updated = firstRow(this.db,
        `UPDATE study_cycle SET end_on = ?
         WHERE sequence = (SELECT MAX(sequence) FROM study_cycle WHERE profile_id = ?)
           AND end_on > ? RETURNING id, start_on`,
        [endOn, profileId, endOn],
      );
      if (updated) {
        const cycleId = toText(updated.id);
        this.savePhases(cycleId, toText(updated.start_on), endOn, phaseLengths);
        this.db.prepare("DELETE FROM study_cycle_day_override WHERE cycle_id = ? AND plan_date > ?")
          .run(cycleId, endOn);
      }
    });
  }

  listDayOverrides(profileId: string, cycleId: string) {
    return allRows(this.db,
      `SELECT d.plan_date, d.minutes FROM study_cycle_day_override d
       JOIN study_cycle c ON c.id = d.cycle_id
       WHERE c.profile_id = ? AND c.id = ? AND d.plan_date BETWEEN c.start_on AND c.end_on
       ORDER BY d.plan_date`,
      [profileId, cycleId],
    ).map((row) => ({ date: toText(row.plan_date), minutes: toInt(row.minutes) }));
  }

  setDayOverride(profileId: string, cycleId: string, date: ISODate, minutes: number | null): void {
    if (!isISODate(date) || (minutes !== null && !inRange(minutes, 0, 600))) {
      throw new RangeError("请检查预设日期，学习时间须为 0 到 600 的整数分钟。");
    }
    transaction(this.db, () => {
      const cycle = this.getLatest(profileId);
      if (!cycle?.intensiveMinutes || cycle.id !== cycleId || date < cycle.startOn || date > cycle.endOn) {
        throw new Error("只能调整本轮强化计划内的学习时间，请刷新计划后重试。");
      }
      if (minutes === null) {
        this.db.prepare("DELETE FROM study_cycle_day_override WHERE cycle_id = ? AND plan_date = ?")
          .run(cycleId, date);
        return;
      }
      this.db.prepare(
        `INSERT INTO study_cycle_day_override (cycle_id, plan_date, minutes) VALUES (?, ?, ?)
         ON CONFLICT(cycle_id, plan_date) DO UPDATE SET minutes = excluded.minutes`,
      ).run(cycleId, date, minutes);
    });
  }

  listMocks(profileId: string): FullMockResult[] {
    return allRows(this.db,
      "SELECT * FROM study_cycle_mock WHERE profile_id = ? ORDER BY mock_on",
      [profileId],
    ).map(mapMock);
  }

  latestMock(profileId: string, through: ISODate): FullMockResult | null {
    const row = firstRow(this.db,
      "SELECT * FROM study_cycle_mock WHERE profile_id = ? AND mock_on <= ? ORDER BY mock_on DESC LIMIT 1",
      [profileId, through],
    );
    return row ? mapMock(row) : null;
  }

  saveMock(profileId: string, result: FullMockResult): void {
    const { cycleId, date, elapsedMinutes, listening, reading, fresh, strict, writingPassed, translationPassed } = result;
    const paper = result.paper.trim();
    const paperKey = normalizeMockPaper(paper);
    if (!isISODate(date) || !paperKey || paper.length > 80 ||
        !inRange(elapsedMinutes, 1, 360) || !inRange(listening, 0, 25) || !inRange(reading, 0, 30) ||
        [fresh, strict, writingPassed, translationPassed].some((value) => typeof value !== "boolean")) {
      throw new RangeError("请检查模考试卷、日期、用时和各项结果。");
    }

    // 归属、日期范围、异日重卷和当天更正均在一条语句里判断。改期后另一轮也不能覆盖旧记录。
    const saved = this.db.prepare(
      `INSERT INTO study_cycle_mock (
         cycle_id, profile_id, mock_on, paper, paper_key, elapsed_minutes, listening, reading,
         fresh, strict, writing_passed, translation_passed, review_failed
       )
       SELECT c.id, c.profile_id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       FROM study_cycle c JOIN study_cycle_intensive i ON i.cycle_id = c.id
       WHERE c.profile_id = ? AND c.id = ? AND ? BETWEEN c.start_on AND c.end_on
         AND NOT EXISTS (
           SELECT 1 FROM study_cycle_mock m
           WHERE m.profile_id = c.profile_id AND m.paper_key = ? AND m.mock_on <> ?
         )
       ON CONFLICT(profile_id, mock_on) DO UPDATE SET
         paper = excluded.paper, paper_key = excluded.paper_key, elapsed_minutes = excluded.elapsed_minutes,
         listening = excluded.listening, reading = excluded.reading, fresh = excluded.fresh, strict = excluded.strict,
         writing_passed = excluded.writing_passed, translation_passed = excluded.translation_passed,
         review_failed = excluded.review_failed
       WHERE study_cycle_mock.cycle_id = excluded.cycle_id AND study_cycle_mock.paper_key = excluded.paper_key`,
    ).run(
      date, paper, paperKey, elapsedMinutes, listening, reading,
      fromBool(fresh), fromBool(strict), fromBool(writingPassed), fromBool(translationPassed), fromBool(result.reviewFailed === true),
      profileId, cycleId, date, paperKey, date,
    );
    if (!saved.changes) throw new Error("请确认模考日期在本轮强化计划内，并检查这份试卷是否已记录过。");
  }

  getMaintenance(profileId: string, cycleId: string): MaintenancePreferences | null {
    const row = firstRow(this.db,
      "SELECT * FROM maintenance_preferences WHERE profile_id = ? AND cycle_id = ?", [profileId, cycleId]);
    return row && {
      paused: toBool(row.paused), minutes: row.minutes == null ? null : toInt(row.minutes),
      days: row.days == null ? null : toInt(row.days), mockDate: row.mock_date == null ? null : toText(row.mock_date),
    };
  }

  saveMaintenance(profileId: string, cycleId: string, preferences: MaintenancePreferences): void {
    const { paused, days, minutes, mockDate } = preferences;
    const result = this.db.prepare(
      `INSERT INTO maintenance_preferences(cycle_id, profile_id, paused, days, minutes, mock_date)
       VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(cycle_id) DO UPDATE SET paused=excluded.paused,
       days=excluded.days, minutes=excluded.minutes, mock_date=excluded.mock_date
       WHERE maintenance_preferences.profile_id=excluded.profile_id`,
    ).run(cycleId, profileId, fromBool(paused), days, minutes, mockDate ?? null);
    if (!result.changes) throw new Error("该计划不属于当前学习者。");
  }

  listMaintenanceLogs(profileId: string, cycleId?: string): MaintenanceLog[] {
    return allRows(this.db,
      `SELECT * FROM maintenance_log WHERE profile_id = ? AND (? IS NULL OR cycle_id = ?) ORDER BY study_on`,
      [profileId, cycleId ?? null, cycleId ?? null],
    ).map(row => ({
      date: toText(row.study_on), kind: toText(row.kind), title: toText(row.title),
      minutes: toInt(row.minutes), note: toText(row.note),
      ...(row.mock_json ? { mock: JSON.parse(toText(row.mock_json)) as FullMockResult } : {}),
    }));
  }

  saveMaintenanceLog(profileId: string, cycleId: string, entry: MaintenanceLog): void {
    if (!isISODate(entry.date) || (entry.mock && (entry.mock.cycleId !== cycleId || entry.mock.date !== entry.date))) {
      throw new Error("请检查训练日期与所属计划。");
    }
    const saved = this.db.prepare(
      `INSERT INTO maintenance_log(cycle_id, profile_id, study_on, kind, title, minutes, note, mock_json)
       SELECT c.id, c.profile_id, ?, ?, ?, ?, ?, ? FROM study_cycle c
       WHERE c.id = ? AND c.profile_id = ? AND c.end_on < ?
       ON CONFLICT(profile_id, study_on) DO UPDATE SET title=excluded.title,
         minutes=excluded.minutes, note=excluded.note, mock_json=excluded.mock_json
       WHERE maintenance_log.cycle_id=excluded.cycle_id AND maintenance_log.kind=excluded.kind`,
    ).run(entry.date, entry.kind, entry.title, entry.minutes, entry.note,
      entry.mock ? JSON.stringify(entry.mock) : null, cycleId, profileId, entry.date);
    if (!saved.changes) throw new Error("日期不在本轮维持期或已有其他训练记录。");
  }

  listDailyBudgets(profileId: string, startOn: ISODate, endOn: ISODate) {
    return allRows(this.db,
      `SELECT plan_date, available_minutes, today_minutes_override FROM daily_plan
       WHERE profile_id = ? AND plan_date BETWEEN ? AND ? ORDER BY plan_date`,
      [profileId, startOn, endOn],
    ).map((row) => ({
      date: toText(row.plan_date),
      availableMinutes: toInt(row.available_minutes),
      todayMinutesOverride: row.today_minutes_override == null ? null : toInt(row.today_minutes_override),
    }));
  }
}
