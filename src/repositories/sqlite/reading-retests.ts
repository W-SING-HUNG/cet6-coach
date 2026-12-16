import type { DatabaseSync } from "node:sqlite";
import type { ISODate } from "@/domain/types";
import { newId } from "@/lib/id";
import type { ReadingRetestQuestionRef, ReadingRetestRecord, ReadingRetestRepository } from "../ports";
import { allRows, firstRow, toInt, toNullableText, toText, type Row } from "./support";

function mapRetest(row: Row): ReadingRetestRecord {
  return {
    id: toText(row.id),
    paperId: toText(row.paper_id),
    contentVersion: toInt(row.content_version),
    sectionId: toText(row.section_id),
    groupId: toText(row.group_id),
    questionId: toText(row.question_id),
    questionNumber: row.question_number === null ? null : toInt(row.question_number),
    dueOn: toNullableText(row.due_on),
    lastReviewedOn: toNullableText(row.last_reviewed_on),
    correctStreak: toInt(row.correct_streak),
    lapses: toInt(row.lapses),
  };
}

export class SqliteReadingRetestRepository implements ReadingRetestRepository {
  constructor(private readonly db: DatabaseSync) {}

  list(profileId: string): ReadingRetestRecord[] {
    return allRows(this.db,
      "SELECT * FROM reading_retest WHERE profile_id = ? ORDER BY due_on, paper_id, question_number, id",
      [profileId],
    ).map(mapRetest);
  }

  get(profileId: string, itemId: string): ReadingRetestRecord | null {
    const row = firstRow(this.db, "SELECT * FROM reading_retest WHERE profile_id = ? AND id = ?", [profileId, itemId]);
    return row ? mapRetest(row) : null;
  }

  schedule(profileId: string, question: ReadingRetestQuestionRef, dueOn: ISODate): void {
    // dueOn 是普通训练次日。早于最近一次复做的旧交卷不能改写之后取得的进度。
    this.db.prepare(
      `INSERT INTO reading_retest (id, profile_id, paper_id, content_version, section_id, group_id,
         question_id, question_number, due_on)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(profile_id, paper_id, content_version, section_id, group_id, question_id)
       DO UPDATE SET due_on = CASE WHEN reading_retest.due_on < excluded.due_on
                                   THEN reading_retest.due_on ELSE excluded.due_on END,
                     correct_streak = 0
       WHERE reading_retest.last_reviewed_on IS NULL OR reading_retest.last_reviewed_on < excluded.due_on`,
    ).run(newId(), profileId, question.paperId, question.contentVersion, question.sectionId,
      question.groupId, question.questionId, question.questionNumber, dueOn);
  }

  recordResult(input: Parameters<ReadingRetestRepository["recordResult"]>[0]): boolean {
    return this.db.prepare(
      `UPDATE reading_retest
       SET due_on = ?, last_reviewed_on = ?,
           correct_streak = CASE WHEN ? THEN correct_streak + 1 ELSE 0 END,
           lapses = lapses + ?
       WHERE profile_id = ? AND id = ? AND due_on = ? AND due_on <= ?`,
    ).run(input.nextDueOn, input.reviewedOn, Number(input.correct), Number(!input.correct),
      input.profileId, input.itemId, input.expectedDueOn, input.reviewedOn).changes === 1;
  }
}
