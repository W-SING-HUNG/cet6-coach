import { mockPaperIdentity } from "@/domain/full-mock";
import { PAPER_CAUSES, PAPER_RESULTS, paperCue, paperMethod, type PaperPractice } from "@/domain/paper-practice";
import type { Skill } from "@/domain/types";
import { addDays } from "@/lib/date";
import type { Repositories } from "@/repositories/ports";
import { getReviewLibrary, getTransferPapers } from "./drill-reminders";

/** 同名是防止误用的线索。书名不同、别名不同，仍需学习者自行确认试卷是否新鲜。 */
export function paperSeenInDrills(repos: Repositories, profileId: string, paper: string, date: string) {
  const key = mockPaperIdentity(paper);
  if (!key) return false;
  return repos.records.listGuidedNotes(profileId, "0001-01-01", date).some(entry =>
    entry.paperPractice && mockPaperIdentity(entry.paperPractice.paper) === key)
    || getTransferPapers(repos, profileId, date).some(used => mockPaperIdentity(used) === key);
}

export interface PaperGuidance {
  title: string;
  evidence: string;
  action: string;
  lessonId: string;
  paperPractice: PaperPractice;
  taskId: string;
  date: string;
}

/** 以本人近期自报为选练线索，不当作客观测量。只统计同一科目、同一错因、不同卷上的明确失误。 */
export function getPaperGuidance(
  repos: Repositories, profileId: string, today: string, skill?: Skill,
): PaperGuidance | null {
  const from = addDays(today, -13);
  const records = getReviewLibrary(repos, profileId, today).flatMap(note => {
    const p = note.paperPractice;
    if (!p || note.complete || note.verified || note.date < from || note.date > today ||
      (skill && p.skill !== skill) || p.result === "correct") return [];
    return [{ taskId: note.id, date: note.date, paperPractice: p }];
  });
  if (!records.length) return null;

  const sources = new Map<string, Set<string>>();
  for (const { paperPractice: p } of records) {
    if (p.result !== "wrong" || !p.cause) continue;
    const papers = sources.get(p.cause) ?? new Set<string>();
    papers.add(mockPaperIdentity(p.paper));
    sources.set(p.cause, papers);
  }
  function score(p: PaperPractice) {
    if (p.result === "pending") return 0;
    if (p.result === "unsure") return 1;
    return 2 + (p.cause ? sources.get(p.cause)?.size ?? 0 : 0);
  }
  const best = records.sort((a, b) => score(b.paperPractice) - score(a.paperPractice) ||
    b.date.localeCompare(a.date))[0];
  const p = best.paperPractice;
  const count = p.cause ? sources.get(p.cause)?.size ?? 0 : 0;
  const result = PAPER_RESULTS[p.result];
  const reason = p.cause ? PAPER_CAUSES[p.cause].label : "";
  const evidence = count > 1
    ? `近 14 天，你在 ${count} 份不同卷名下都记过「${reason}」，先换题检验。`
    : `${best.date} 自记「${result}」${reason ? " · " + reason : ""}。仅供选练。`;
  const { action, lessonId } = paperMethod(p);
  return { ...best, title: paperCue(p), action, evidence, lessonId };
}
