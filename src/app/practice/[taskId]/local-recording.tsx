"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { ChevronDown, Repeat2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { videoClock } from "@/domain/course-guide";
import type { ListeningCue } from "@/domain/drill-work";

type Segment = { from: number; to?: number };
const speeds = [0.75, 0.9, 1, 1.1, 1.25];
const stamp = (seconds: number) => videoClock(Math.floor(seconds));

/** A file or set change starts a new player. Changes to the bookmark never replace the source. */
export function LocalRecording({ file, set, previous, onAudio }: {
  file: File; set: number | null; previous?: ListeningCue; onAudio: (value: ListeningCue) => void;
}) {
  const player = useRef<HTMLAudioElement>(null);
  const panel = useId();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<"output" | "file">();
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [segment, setSegment] = useState<Segment>();
  const [rate, setRate] = useState(1);
  const startPosition = useEffectEvent(() => previous?.set === set && !previous.ended ? previous.seconds : 0);
  const report = useEffectEvent(onAudio);
  const looping = useEffectEvent(() => segment?.to !== undefined);

  useEffect(() => {
    const element = player.current;
    if (!element || failed) return;
    const url = URL.createObjectURL(file.slice(0, file.size, "audio/mpeg"));
    let started = false;
    let last = -1;
    let finished = false;
    function restore() {
      if (!element) return;
      const position = startPosition();
      if (position > 0 && position < element.duration) element.currentTime = position;
      setReady(true);
    }
    function record() {
      if (!started || !element || set === null || !Number.isFinite(element.currentTime)) return;
      const seconds = Math.floor(element.currentTime);
      const ended = element.ended;
      if (seconds > 7200 || (last === seconds && finished === ended) || (ended && looping())) return;
      last = seconds;
      finished = ended;
      report({ set, seconds, ended });
    }
    function play() {
      started = true;
      record();
    }
    function error() {
      const reason = element?.error?.message ?? "";
      setFailed(/AudioSink|MediaSinkAudio|audio output|audio device/i.test(reason) ? "output" : "file");
    }
    function speed() { if (element) setRate(element.playbackRate); }
    const events = { loadedmetadata: restore, playing: play, timeupdate: record, pause: record,
      seeked: record, ended: record, ratechange: speed, error };
    for (const [name, fn] of Object.entries(events)) element.addEventListener(name, fn);
    element.src = url;
    return () => {
      for (const [name, fn] of Object.entries(events)) element.removeEventListener(name, fn);
      element.pause();
      element.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [file, set, failed]);

  // Schedule just the next boundary. Recalculate it after a seek, pause, or speed change.
  useEffect(() => {
    const element = player.current;
    const to = segment?.to;
    if (!element || failed || !segment || to === undefined) return;
    const { from } = segment;
    let wake: number | undefined;
    const cancel = () => window.clearTimeout(wake);
    function schedule() {
      cancel();
      if (!element || to === undefined || element.seeking || (element.paused && !element.ended)) return;
      const remaining = to - element.currentTime;
      if (remaining < .025 || element.currentTime < from - .05 || element.ended) {
        const resume = element.ended;
        element.currentTime = from;
        if (resume) void element.play().catch(() => setMessage("点播放继续精听。"));
      } else if (element.playbackRate > 0) {
        wake = window.setTimeout(schedule, Math.ceil(remaining * 1000 / element.playbackRate));
      }
    }
    const events = { playing: schedule, seeking: cancel, seeked: schedule, ratechange: schedule, ended: schedule,
      pause: cancel, waiting: cancel };
    for (const [name, fn] of Object.entries(events)) element.addEventListener(name, fn);
    schedule();
    return () => {
      cancel();
      for (const [name, fn] of Object.entries(events)) element.removeEventListener(name, fn);
    };
  }, [segment, failed]);

  function changeSpeed(value: number) {
    if (!player.current) return;
    setMessage("");
    try {
      player.current.playbackRate = value;
      setRate(player.current.playbackRate);
    } catch {
      setMessage("当前浏览器不支持这个速度，请用原速播放。");
    }
  }

  function startLoop() {
    const element = player.current;
    if (!element || !segment) return;
    if (element.currentTime - segment.from < 1) {
      setMessage("终点要比起点至少晚 1 秒，请先向后播放。");
      return;
    }
    setMessage("");
    setSegment({ from: segment.from, to: element.currentTime });
    element.currentTime = segment.from;
    void element.play().catch(() => setMessage("点播放开始循环。"));
  }

  if (failed) return (
    <div className="mt-2">
      <p role="alert" className="text-warn">
        {failed === "output" ? "无法连接声音输出设备。请检查耳机或扬声器后重试。" : "这段录音无法播放，请重试或换一份 MP3。"}
      </p>
      <Button size="sm" variant="secondary" className="mt-2" onClick={() => {
        setReady(false);
        setRate(1);
        setSegment(undefined);
        setExpanded(false);
        setMessage("");
        setFailed(undefined);
      }}>重新加载录音</Button>
    </div>
  );
  return (
    <div className="min-w-0">
      <audio controls preload="metadata" ref={player} className="mt-2 block h-11 w-full" aria-label="本套听力录音" />
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-1">
        <Button variant="ghost" size="sm" className="min-h-11 px-1.5" disabled={!ready}
          onClick={() => {
            const element = player.current;
            if (element) element.currentTime = Math.max(segment?.to ? segment.from : 0, element.currentTime - 5);
          }}>
          <RotateCcw aria-hidden size={15} />回退 5 秒
        </Button>
        <Button variant="ghost" size="sm" className="min-h-11 px-1.5 text-accent" disabled={!ready}
          aria-expanded={expanded} aria-controls={panel} onClick={() => setExpanded(!expanded)}>
          <Repeat2 aria-hidden size={16} />{segment?.to ? "循环中" : "精听"}
          <ChevronDown aria-hidden size={14} className={expanded ? "rotate-180" : ""} />
        </Button>
      </div>
      <div id={panel} hidden={!expanded} className="mb-2 border-t border-edge pt-2">
        <label className="flex items-center justify-between gap-2 font-medium">播放速度
          <select value={rate} onChange={event => changeSpeed(Number(event.target.value))}
            className="h-11 rounded-sm border border-edge-strong bg-surface-raised px-2 text-sm text-content">
            {!speeds.includes(rate) && <option value={rate}>{rate}×</option>}
            {speeds.map(speed => <option key={speed} value={speed}>{speed === 1 ? "原速" : speed + "×"}</option>)}
          </select>
        </label>
        <p className="mt-2 text-[13px] leading-relaxed" role="status">
          {segment?.to ? `循环 ${stamp(segment.from)} – ${stamp(segment.to)}`
            : segment ? `起点 ${stamp(segment.from)} · 听到句末，点「设终点」。`
              : "第一遍用原速听。复盘时，在没听清的句子前点「设起点」。"}
        </p>
        {segment?.to ? (
          <Button className="mt-2" size="sm" variant="secondary" block onClick={() => {
            setSegment(undefined); setMessage("");
          }}>停止循环</Button>
        ) : (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button size="sm" variant="secondary" onClick={() => {
              if (!player.current) return;
              setMessage("");
              setSegment({ from: player.current.currentTime });
            }}>{segment ? "重设起点" : "设起点"}</Button>
            <Button size="sm" disabled={!segment} onClick={startLoop}>设终点</Button>
          </div>
        )}
        {message && <p role="alert" className="mt-2 text-[13px] text-warn">{message}</p>}
      </div>
    </div>
  );
}
