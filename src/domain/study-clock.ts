import { WRITTEN_EXAM_DURATION_MINUTES } from "./paper";

export const MOCK_LIMIT_SECONDS = WRITTEN_EXAM_DURATION_MINUTES * 60;
export type ClockMode = "reading" | "exercise" | "mock" | "drill";
export type StudyClock = {
  id: string;
  mode: ClockMode;
  since: number | null;
  spent: number;
  updated: number;
  ended?: true;
  overtime?: number;
};
export type ClockCommand = "start" | "pause" | "finish" | "on-time" | "clear";

export function clockSeconds(value: StudyClock | undefined, now: number) {
  return Math.floor(elapsed(value, now) / 1000);
}

function elapsed(value: StudyClock | undefined, now: number) {
  return value ? value.spent + (value.since === null ? 0 : Math.max(0, now - value.since)) : 0;
}

export function studyMinutes(seconds: number) {
  return Math.max(1, Math.ceil(seconds / 60));
}

export function clockText(seconds: number) {
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

// 只保留最近的计时数字。题目、答案和讲义从不进入共享计时记录。
export function readClocks(raw: string, now: number): StudyClock[] {
  try {
    const rows = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    return rows.filter(row => row && typeof row.id === "string" && row.id.length < 200 &&
      ["reading", "exercise", "mock", "drill"].includes(row.mode) &&
      Number.isSafeInteger(row.spent) && row.spent >= 0 &&
      Number.isSafeInteger(row.updated) && Math.abs(now - row.updated) < 86400000 &&
      (row.since === null || (Number.isSafeInteger(row.since) && row.since > 0 && row.since <= now + 1000))
    ).slice(0, 40);
  } catch {
    return [];
  }
}

export function updateClocks(rows: StudyClock[], id: string, mode: ClockMode, command: ClockCommand,
  now: number, replaceId?: string): StudyClock[] {
  const current = rows.find(x => x.id === id);
  const rest = rows.filter(x => x.id !== id);
  if (command === "clear") return rest;
  if (current?.ended) return rows;
  if (command === "start") {
    if (current?.since != null || rest.some(x => x.since !== null && (x.mode === "mock" || x.id !== replaceId))) return rows;
    const others = rest.map(item => item.since === null ? item : {
      ...item, spent: elapsed(item, now), since: null, updated: now,
    });
    return [{ id, mode, spent: current?.spent ?? 0, since: now, updated: now }, ...others].slice(0, 40);
  }
  if (current?.since == null || current.mode !== mode) return rows;
  const spent = elapsed(current, now);
  if (command === "pause") {
    if (mode === "mock") return rows;
    return [{ ...current, spent, since: null, updated: now }, ...rest];
  }
  if (mode !== "mock") return rows;
  const limit = MOCK_LIMIT_SECONDS * 1000;
  if (command === "on-time" && spent < limit) return rows;
  return [{ ...current, ended: true, since: null, updated: now,
    spent: command === "on-time" ? limit : spent,
    overtime: Math.floor(Math.max(0, spent - limit) / 1000) }, ...rest];
}
