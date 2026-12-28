/** Temporary answers belong to one tab. No prompt, reference answer or login token belongs here. */
const prefix = "summit-six:answers:v1:";

export type DraftIdentity = { slot: string; revision: string };
export type DraftStatus = "empty" | "stored" | "restored" | "temporary" | "outdated";

type Snapshot<T> = { value: T; status: DraftStatus };

export function forgetAnswerDraft(slot: string) {
  try { sessionStorage.removeItem(prefix + slot); } catch { /* Storage may be disabled. */ }
}

export function clearAnswerDrafts() {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(prefix)) sessionStorage.removeItem(key);
    }
  } catch { /* An unavailable browser cache must not block logout. */ }
}

/** One store per mounted exercise. React reads the empty snapshot during server rendering and
 * hydration. The first client read restores it before any writes, including in Strict Mode. */
export function answerDraftStore<T>(
  identity: DraftIdentity | undefined, initial: T, decode: (input: unknown) => T | null,
) {
  const start: Snapshot<T> = { value: initial, status: "empty" };
  let current: Snapshot<T> | undefined;
  let finished = false;
  const listeners = new Set<() => void>();

  function read(): Snapshot<T> {
    if (!identity) return start;
    let raw: string | null;
    try { raw = sessionStorage.getItem(prefix + identity.slot); }
    catch { return { ...start, status: "temporary" }; }
    if (!raw) return start;
    try {
      const envelope = JSON.parse(raw);
      const value = envelope?.revision === identity.revision ? decode(envelope.value) : null;
      if (value !== null) return { value, status: "restored" };
    } catch { /* Ignore incomplete or unreadable drafts. */ }
    return { ...start, status: "outdated" };
  }

  const snapshot = () => current ??= read();

  function patch(change: Partial<T>) {
    const value = { ...snapshot().value, ...change };
    let status: DraftStatus = "temporary";
    if (identity && !finished) {
      try {
        sessionStorage.setItem(prefix + identity.slot, JSON.stringify({ revision: identity.revision, value }));
        status = "stored";
      } catch {
        // A previous copy would look like the most recent answer on reload.
        forgetAnswerDraft(identity.slot);
      }
    }
    current = { value, status };
    listeners.forEach(listener => listener());
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    snapshot,
    serverSnapshot: () => start,
    patch,
    finish() {
      finished = true;
      if (identity) forgetAnswerDraft(identity.slot);
    },
  };
}
