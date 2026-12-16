import type { DatabaseSync } from "node:sqlite";
import type { CoachState } from "@/domain/coach";
import type { CoachRepository } from "../ports";
import { type Row, firstRow, allRows, toInt, toText, toNullableText } from "./support";

function mapState(row: Row): CoachState {
  return {
    lessonId: toText(row.lesson_id), answered: toInt(row.answered), correct: toInt(row.correct),
    firstChoice: toInt(row.first_choice), lastChoice: toInt(row.last_choice), lastOn: toText(row.last_on), roundHits: toInt(row.round_hits),
    streak: toInt(row.streak), dueOn: toNullableText(row.due_on),
  };
}

export class SqliteCoachRepository implements CoachRepository {
  constructor(private readonly db: DatabaseSync) {}

  list(profileId: string): CoachState[] {
    return allRows(this.db, "SELECT * FROM coach_progress WHERE profile_id = ? ORDER BY lesson_id", [profileId])
      .map(mapState);
  }

  get(profileId: string, lessonId: string) {
    const row = firstRow(this.db, "SELECT * FROM coach_progress WHERE profile_id = ? AND lesson_id = ?",
      [profileId, lessonId]);
    return row ? mapState(row) : undefined;
  }

  advance(profileId: string, next: CoachState): boolean {
    const { lessonId, answered, correct, firstChoice, lastChoice, lastOn, roundHits, streak, dueOn } = next;
    const args = [answered, correct, firstChoice, lastChoice, lastOn, roundHits, streak, dueOn, profileId, lessonId];
    const write = answered === 1
      ? this.db.prepare(`INSERT INTO coach_progress
          (answered, correct, first_choice, last_choice, last_on, round_hits, streak, due_on, profile_id, lesson_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(profile_id, lesson_id) DO NOTHING`).run(...args)
      : this.db.prepare(`UPDATE coach_progress SET answered=?, correct=?, first_choice=?, last_choice=?, last_on=?,
          round_hits=?, streak=?, due_on=? WHERE profile_id=? AND lesson_id=? AND answered=?`)
        .run(...args, answered - 1);
    return write.changes === 1;
  }
}
