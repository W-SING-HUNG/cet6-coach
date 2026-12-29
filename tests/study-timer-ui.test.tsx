// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pausePracticeForRest, useStudyTimer } from "@/components/study-timer";

describe("浏览器计时", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T08:00:00Z"));
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(["exercise", "drill"] as const)("休息时只暂停本次收起的 %s 计时，保留已用的时间", async mode => {
    const timer = renderHook(() => useStudyTimer("started", mode, true));
    await act(async () => vi.advanceTimersByTimeAsync(18000));
    await act(async () => pausePracticeForRest(["different"]));
    expect(timer.result.current.running).toBe(true);
    await act(async () => pausePracticeForRest(["started"]));
    await act(async () => vi.advanceTimersByTimeAsync(20000));
    expect(timer.result.current.running).toBe(false);
    expect(timer.result.current.elapsed()).toBe(18);
  });

  it("刷新时续接阅读，关掉页面前已暂停的任务刷新后仍暂停", async () => {
    const begin = () => renderHook(() => useStudyTimer("first", "reading", true));
    const a = begin();
    await act(async () => vi.advanceTimersByTimeAsync(360000));
    a.unmount();
    const b = begin();
    await act(async () => vi.advanceTimersByTimeAsync(25000));
    expect(b.result.current.elapsed()).toBe(385);
    expect(b.result.current.minutes).toBe(7);
    await act(async () => { await b.result.current.pause(); });
    b.unmount();
    const c = begin();
    await act(async () => vi.advanceTimersByTimeAsync(360000));
    expect(c.result.current.elapsed()).toBe(385);
    expect(c.result.current.running).toBe(false);
  });

  it("打开其他页面不抢计时，只有确认后才能切换", async () => {
    const a = renderHook(() => useStudyTimer("essay", "exercise", true));
    await act(async () => vi.advanceTimersByTimeAsync(62000));
    const b = renderHook(() => useStudyTimer("second", "reading", true));
    expect(b.result.current.running).toBe(false);
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    await act(async () => { await b.result.current.toggle(); });
    expect(a.result.current.running).toBe(true);
    await act(async () => { await b.result.current.toggle(); });
    await act(async () => vi.advanceTimersByTimeAsync(8000));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(a.result.current.elapsed()).toBe(62);
    expect(a.result.current.running).toBe(false);
    expect(b.result.current.elapsed()).toBe(8);
  });

  it("模考的确认等待不算考试时间，刷新后仍在登记阶段", async () => {
    const a = renderHook(() => useStudyTimer("mock", "mock"));
    await act(async () => { await a.result.current.toggle(); });
    const other = renderHook(() => useStudyTimer("essay", "exercise", true));
    expect(other.result.current.other?.mode).toBe("mock");
    await act(async () => { expect(await other.result.current.toggle()).toBe(false); });
    const stopAt = Date.now() + 7801000;
    vi.setSystemTime(stopAt + 72000);
    await act(async () => { await a.result.current.finish(false, stopAt); });
    a.unmount();
    const b = renderHook(() => useStudyTimer("mock", "mock"));
    expect(b.result.current.ended).toBe(true);
    expect(b.result.current.elapsed()).toBe(7801);
    expect(b.result.current.minutes).toBe(131);
    expect(other.result.current.other).toBeUndefined();
  });
});
