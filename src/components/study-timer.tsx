"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Pause, Play, Timer } from "lucide-react";
import Link from "next/link";
import { clockSeconds, clockText, readClocks, studyMinutes, updateClocks, type ClockCommand, type ClockMode } from "@/domain/study-clock";

import { storageScope } from "@/lib/study-session";

function clockKey() {
  const scope = storageScope();
  return "summit-six:study-clocks:v1" + (scope ? ":" + scope : "");
}
const changed = "summit-six:clock-changed";
let fallback = "";
const names = { reading: "在线阅读", mock: "整卷模考", drill: "专项练习", exercise: "练习" };

function snapshot() {
  if (fallback) return fallback;
  try { return localStorage.getItem(clockKey()) || "[]"; }
  catch { return fallback || "[]"; }
}
function subscribe(refresh: () => void) {
  window.addEventListener(changed, refresh);
  window.addEventListener("storage", refresh);
  window.addEventListener("pageshow", refresh);
  return () => {
    window.removeEventListener(changed, refresh);
    window.removeEventListener("storage", refresh);
    window.removeEventListener("pageshow", refresh);
  };
}

async function change(id: string, mode: ClockMode, command: ClockCommand, auto = false, stopAt?: number) {
  function write() {
    const rows = readClocks(snapshot(), Date.now());
    const other = rows.find(x => x.id !== id && x.since !== null);
    if (auto && (other || rows.some(x => x.id === id))) return false;
    if (command === "start" && other) {
      if (other.mode === "mock") return false;
      if (!window.confirm(names[other.mode] + "仍在计时。暂停上一项，开始这一项吗？")) return false;
    }
    const updated = updateClocks(rows, id, mode, command, stopAt ?? Date.now(), other?.id);
    if (updated === rows) return false;
    const next = JSON.stringify(updated);
    try { localStorage.setItem(clockKey(), next); fallback = ""; }
    catch { fallback = next; }
    window.dispatchEvent(new Event(changed));
    return true;
  }
  // 多个标签页同时操作时串行读取和写回，避免两个时钟各自认领同一段时间。
  if (navigator.locks?.request) return navigator.locks.request(clockKey(), write);
  return write();
}

function useClocks() {
  const data = useSyncExternalStore(subscribe, snapshot, () => "");
  const [now, setNow] = useState(() => Date.now());
  const rows = data ? readClocks(data, now) : [];
  const running = rows.some(row => row.since !== null);
  useEffect(() => {
    let wake: number;
    const tick = () => {
      window.clearTimeout(wake);
      const time = Date.now();
      setNow(time);
      if (running && !document.hidden) {
        const live = readClocks(data, time).find(x => x.since !== null);
        if (live?.since != null) {
          const offset = (live.spent + Math.max(0, time - live.since)) % 1000;
          wake = window.setTimeout(tick, 1000 - offset);
        }
      }
    };
    wake = window.setTimeout(tick, 0);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(wake);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [data, running]);
  return { ready: !!data, rows, now, temporary: !!fallback };
}

export function useStudyTimer(id: string, mode: ClockMode, auto = false) {
  const { ready, rows, now, temporary } = useClocks();
  const value = rows.find(row => row.id === id);
  const other = rows.find(row => row.id !== id && row.since !== null);
  const running = value?.since != null;
  const seconds = clockSeconds(value, now);
  useEffect(() => {
    if (auto && ready) void change(id, mode, "start", true);
  }, [id, mode, auto, ready]);
  return {
    ready, running, temporary, other, seconds, ended: value?.ended, overtime: value?.overtime,
    minutes: seconds || value ? studyMinutes(seconds) : undefined,
    elapsed: () => clockSeconds(readClocks(snapshot(), Date.now()).find(x => x.id === id), Date.now()),
    toggle: () => change(id, mode, running ? "pause" : "start"),
    pause: () => change(id, mode, "pause"),
    finish: (onTime: boolean, stopAt: number) => change(id, mode, onTime ? "on-time" : "finish", false, stopAt),
    clear: () => change(id, mode, "clear"),
  };
}

export type StudyTimer = ReturnType<typeof useStudyTimer>;

export function TimerControl({ timer }: { timer: StudyTimer }) {
  const name = timer.running ? "暂停计时" : timer.other ? "切换计时" : timer.minutes ? "继续计时" : "开始计时";
  if (timer.other?.mode === "mock") return <Link className="inline-flex min-h-11 items-center text-xs font-medium text-accent"
    href={"/practice/" + encodeURIComponent(timer.other.id)}>返回模考</Link>;
  return <button type="button" aria-label={name} title={name} disabled={!timer.ready} onClick={() => void timer.toggle()}
    className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold text-accent">
    {timer.running ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
    {timer.other ? <span className="text-xs">切换计时</span> : <>
      <span role="timer" className="tabular">{clockText(timer.seconds)}</span>
      <span className="hidden lg:inline">{timer.running ? "暂停" : timer.minutes ? "继续" : "开始"}</span>
    </>}
  </button>;
}

export function useRunningMock() {
  return useClocks().rows.find(x => x.mode === "mock" && x.since !== null);
}

export function ActiveClock() {
  const { rows, now } = useClocks();
  const live = rows.find(x => x.since !== null);
  if (!live) return null;
  return <div className="flex min-h-11 flex-wrap items-center justify-center gap-x-2 bg-accent-soft px-2 text-sm font-medium text-accent sm:gap-x-4">

    <Timer className="size-4 shrink-0" aria-hidden />
    <span>{names[live.mode]}计时中 · <span className="tabular">{clockText(clockSeconds(live, now))}</span></span>
    {live.mode === "mock" ? <><Link className="inline-flex min-h-11 items-center underline" href={"/practice/" + encodeURIComponent(live.id)}>回到模考</Link>
      <button className="min-h-11 text-content-soft" onClick={() => {
        if (window.confirm("放弃这次计时吗？计时将清零，不会保存成绩。")) void change(live.id, live.mode, "clear");
      }}>放弃计时</button></>
      : <button className="min-h-11 underline" onClick={() => void change(live.id, live.mode, "pause")}>暂停计时</button>}
  </div>;
}
