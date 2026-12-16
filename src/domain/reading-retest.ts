import type { TaskContentRef } from "./models";

/** Read the exact questions assigned to a daily review block. */
export function readingRetestIdsOf(ref: TaskContentRef | null): string[] {
  if (ref?.contentType !== "reading_retest") return [];
  try {
    const ids: unknown = JSON.parse(ref.contentId);
    return Array.isArray(ids) && ids.every((id): id is string => typeof id === "string" && id.length > 0)
      ? [...new Set(ids)]
      : [];
  } catch {
    return [];
  }
}
