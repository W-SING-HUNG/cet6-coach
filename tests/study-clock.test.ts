import { describe, expect, it } from "vitest";
import { clockSeconds, clockText, MOCK_LIMIT_SECONDS, readClocks, studyMinutes, updateClocks } from "@/domain/study-clock";

const start = Date.UTC(2026, 11, 1);

describe("学习计时", () => {
  it("刷新后接续，暂停等待不占学习时间", () => {
    const a = updateClocks([], "a", "reading", "start", start);
    const restored = readClocks(JSON.stringify(a), start + 360000);
    const b = updateClocks(restored, "a", "reading", "pause", start + 385000);
    const c = updateClocks(b, "a", "reading", "start", start + 485000);
    expect(clockSeconds(b[0], start + 485000)).toBe(385);
    expect(clockText(clockSeconds(c[0], start + 486000))).toBe("06:26");
    expect(studyMinutes(385)).toBe(7);
    expect(studyMinutes(25)).toBe(1);
    expect(studyMinutes(360)).toBe(6);
  });

  it("同一任务跨标签只计一次，确认切换后冻结上一项", () => {
    const a = updateClocks([], "a", "exercise", "start", start);
    expect(updateClocks(a, "a", "exercise", "start", start + 5000)).toBe(a);
    expect(updateClocks(a, "b", "drill", "start", start + 5000)).toBe(a);
    const b = updateClocks(a, "b", "drill", "start", start + 5000, "a");
    expect(b.filter(row => row.since !== null).map(row => row.id)).toEqual(["b"]);
    expect(clockSeconds(b[1], start + 9000)).toBe(5);
    expect(updateClocks(b, "b", "drill", "clear", start + 10000)).toEqual([b[1]]);
  });

  it("模考禁止中途切换，提前不能按到点登记，确认时冻结停笔时刻", () => {
    const a = updateClocks([], "x", "mock", "start", start);
    const end = start + 7801000;
    expect(updateClocks(a, "x", "mock", "pause", end)).toBe(a);
    expect(updateClocks(a, "y", "reading", "start", end, "x")).toBe(a);
    expect(updateClocks(a, "x", "mock", "on-time", end - 2000)).toBe(a);
    const b = updateClocks(a, "x", "mock", "on-time", end);
    expect(clockSeconds(b[0], end + 60000)).toBe(MOCK_LIMIT_SECONDS);
    expect(b[0].overtime).toBe(1);
    expect(studyMinutes(clockSeconds(b[0], end + 60000))).toBe(130);
    expect(updateClocks(b, "x", "mock", "start", end + 1000)).toBe(b);
    const c = updateClocks(a, "x", "mock", "finish", end);
    expect(clockText(clockSeconds(c[0], end + 30000))).toBe("130:01");
    expect(studyMinutes(clockSeconds(c[0], end + 30000))).toBe(131);
  });

  it("忽略损坏与过期记录", () => {
    expect(readClocks("?", start)).toEqual([]);
    expect(readClocks('[{"id":"unknown"}]', start)).toEqual([]);
    const a = updateClocks([], "x", "mock", "start", start);
    expect(readClocks(JSON.stringify(a), start + 86400000)).toEqual([]);
  });
});
