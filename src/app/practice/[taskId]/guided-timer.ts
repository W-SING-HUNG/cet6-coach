import { useEffect, useState } from "react";

interface Timer {
  started: number | null;
  elapsed: number;
}

function elapsedAt(timer: Timer, now: number) {
  return timer.elapsed + (timer.started === null ? 0 : Math.max(0, now - timer.started));
}

function restore(key: string): Timer {
  try {
    const timer = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (timer && Number.isSafeInteger(timer.elapsed) && timer.elapsed >= 0 &&
        (timer.started === null || (Number.isSafeInteger(timer.started) && timer.started > 0))) {
      return timer;
    }
  } catch {
    // 浏览器禁用临时存储时仍能在本页计时。
  }
  return { started: null, elapsed: 0 };
}

/** 只在按键时保存计时状态，按时间戳计算时长，切到音频播放器后也能计时。 */
export function useDrillTimer(taskId: string) {
  const key = `cet6:drill-timer:${taskId}`;
  const [timer, setTimer] = useState<Timer | null>(null);
  const [now, setNow] = useState(0);
  const running = timer != null && timer.started !== null;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setNow(Date.now());
      setTimer(restore(key));
    });
    return () => cancelAnimationFrame(frame);
  }, [key]);

  useEffect(() => {
    if (!running) return;
    const tick = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(tick);
  }, [running]);

  function toggle() {
    if (!timer) return;
    const time = Date.now();
    const next = running
      ? { started: null, elapsed: Math.max(1, elapsedAt(timer, time)) }
      : { started: time, elapsed: timer.elapsed };
    setTimer(next);
    setNow(time);
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      // 禁用临时存储不影响提交。
    }
  }

  function clear() {
    try {
      sessionStorage.removeItem(key);
    } catch {
      // 仅清理本标签页的计时缓存。
    }
  }

  const elapsed = timer ? elapsedAt(timer, now) : 0;
  return {
    ready: Boolean(timer), running, toggle, clear,
    minutes: elapsed > 0 ? Math.ceil(elapsed / 60000) : undefined,
    seconds: Math.floor(elapsed / 1000),
  };
}
