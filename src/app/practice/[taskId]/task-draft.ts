import { z } from "zod";
import { RECALL_WORD_LIMIT } from "@/domain/review-deck";
import type { ContentView } from "./content-view";
import type { DueItem } from "./review-exercise";

const schema = z.object({
  text: z.string(),
  choices: z.record(z.string(), z.string()),
  index: z.number().int().nonnegative(),
  flags: z.record(z.string(), z.boolean()),
  reviewed: z.array(z.string()),
  revealed: z.array(z.string()),
  recallDrafts: z.record(z.string(), z.string().max(RECALL_WORD_LIMIT)),
});

export type TaskDraft = z.infer<typeof schema>;

export function decodeTaskDraft(input: unknown, content: ContentView, items: DueItem[]): TaskDraft | null {
  const result = schema.safeParse(input);
  if (!result.success) return null;
  const draft = result.data;
  const words = content.kind === "vocabulary" ? content.entries : [];
  const due = content.kind === "review" ? items : [];
  if (draft.index >= Math.max(1, words.length, due.length)) return null;
  if (draft.text && content.kind !== "translation" && content.kind !== "writing") return null;

  const entries = new Map(words.map(entry => [entry.id, entry]));
  if (Object.keys(draft.flags).some(id => !entries.has(id))) return null;
  for (const [id, answer] of Object.entries(draft.choices)) {
    if (!entries.get(id)?.choices.some(choice => choice.id === answer)) return null;
  }

  const review = new Map(due.map(item => [item.id, item]));
  const revealed = new Set(draft.revealed);
  if (revealed.size !== draft.revealed.length || new Set(draft.reviewed).size !== draft.reviewed.length) return null;
  if ([...revealed, ...Object.keys(draft.recallDrafts)].some(id => !review.get(id)?.check)) return null;
  if (draft.reviewed.some(id => !review.has(id) || (review.get(id)?.check && !revealed.has(id)))) return null;
  return draft;
}
