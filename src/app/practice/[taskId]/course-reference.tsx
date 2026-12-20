"use client";

import { useState } from "react";
import { ArrowUpRight, ChevronDown, LibraryBig } from "lucide-react";
import { COURSE_GUIDES, seriesLink, videoClock, videoLink, type CourseProgress, type CourseTrack } from "@/domain/course-guide";
import { Input } from "@/components/ui/field";
import type { Bookmark, ListeningCue } from "@/domain/drill-work";
import { LocalHandouts } from "./local-handouts";

export type MarkDraft = { mark?: Bookmark; error?: string };

export function CourseReference({ track, progress, minutes, onMark, onAudio }: {
  track: CourseTrack;
  progress: CourseProgress;
  minutes: number;
  onMark: (value: MarkDraft) => void;
  onAudio: (value: ListeningCue) => void;
}) {
  const { videos } = COURSE_GUIDES[track];
  const [id, select] = useState(progress.next?.id ?? videos[0].id);
  const current = videos.find(item => item.id === id)!;
  const previous = progress.marks[id];
  const offset = previous?.watched ? 0 : previous?.seconds ?? 0;
  const [position, setPosition] = useState("");
  const [watched, setWatched] = useState(false);
  const [error, setError] = useState("");
  function change(text: string, done: boolean) {
    setPosition(text);
    setWatched(done);
    const time = /^(\d{1,3})(?:[:：]([0-5]\d))?$/.exec(text.trim());
    const seconds = done ? current.seconds : time ? Number(time[1]) * 60 + Number(time[2] ?? 0) : 0;
    const invalid = !done && text.trim() && (!seconds || seconds >= current.seconds)
      ? `请填本讲 ${videoClock(current.seconds)} 以内的时间，如 08:30。看完请勾选本讲已看完。` : "";
    setError(invalid);
    onMark(invalid ? { error: invalid } : seconds ? { mark: { video: id, watched: done, seconds } } : {});
  }
  return (
    <details className="group/course mt-4 border-t border-edge pt-1">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 font-medium text-content">
        <LibraryBig aria-hidden className="size-4 shrink-0 text-accent" />
        <span className="text-sm">瑞斯拜 · 讲义与视频</span>
        <span className="ml-auto text-xs text-content-soft">{progress.audio && !progress.audio.ended ? "可续听" :
          progress.next && progress.marks[progress.next.id] ? "可续看" : "选用"}</span>
        <ChevronDown aria-hidden className="size-4 transition-transform group-open/course:rotate-180" />
      </summary>
      <LocalHandouts track={track} previous={progress.audio} onAudio={onAudio} />
      <div className="mt-3 rounded-xl bg-accent-soft/65 p-3.5 text-sm sm:p-4">
        <label htmlFor="course-video" className="flex flex-wrap justify-between gap-2 font-medium text-content">
          26 下 · 视频选讲
          <span className="text-xs text-content-soft">已看 {progress.watched} / {videos.length}</span>
        </label>
        <select className="mt-2 h-11 w-full min-w-0 rounded-md border border-edge-strong bg-surface-raised px-2"
          id="course-video" value={id} onChange={e => { select(e.target.value); change("", false); }}>
          {videos.map((v, i) => <option key={v.id} value={v.id}>
            {progress.marks[v.id]?.watched ? "✓ " : ""}{i + 1}. {v.topic} · {videoClock(v.seconds)}
          </option>)}
        </select>
        <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
          {minutes < 15 ? "时间短，先独立练习。讲解可以下次再看。" :
            `先独立做，遇到难点可在本项内看约 ${Math.min(10, Math.floor(minutes / 5))} 分钟讲解，保留复盘时间。`}
        </p>
        <div className="flex flex-wrap gap-x-5">
          <a href={videoLink(current, offset)} target="_blank" rel="noreferrer noopener"
            className="inline-flex min-h-11 items-center gap-1 font-semibold text-accent hover:underline">
            {offset ? `从 ${videoClock(offset)} 续看` : "在 B 站打开"}<ArrowUpRight aria-hidden className="size-4" />
          </a>
          <a href={seriesLink(track)} target="_blank" rel="noreferrer noopener"
            className="inline-flex min-h-11 items-center text-content-soft hover:underline">完整合集</a>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 border-t border-accent/15 pt-2">
          <label className="flex items-center gap-2">
            看到
            <Input value={position} onChange={e => change(e.target.value, watched)}
              placeholder={offset ? videoClock(offset) : "分:秒"} maxLength={6} aria-invalid={!!error}
              disabled={watched} className="h-11 w-24 bg-surface-raised tabular-nums" />
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-2">
            <input type="checkbox" checked={watched} onChange={e => change(position, e.target.checked)}
              className="size-4 accent-accent" />本讲已看完
          </label>
        </div>
        {error && <p role="alert" className="mt-2 text-warn">{error}</p>}
        <p className="mt-2 text-xs leading-relaxed text-content-soft">选填，和练习一起保存。看课进度由你标记，不计入测评。</p>
      </div>
    </details>
  );
}
