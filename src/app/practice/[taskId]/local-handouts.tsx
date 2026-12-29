"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { FileText, FolderOpen } from "lucide-react";
import { audioLabel, COURSE_GUIDES, type CourseTrack } from "@/domain/course-guide";
import type { ListeningCue } from "@/domain/drill-work";

// 只在当前标签页保留匹配的文件。不会把目录、文件名或文件内容提交给服务器。
const paths = Object.values(COURSE_GUIDES).map(item => `${item.folder}/${item.file}`);
const sets = [1, 2, 3, 4, 5];
function listeningPaths(set: number) {
  return [
    `4.听力/音频/第${set}套.mp3`,
    `4.听力/答案及听力原文/第${set}套.pdf`,
  ];
}
const files = new Set([...paths, ...sets.flatMap(listeningPaths)]);
let selection: Map<string, File> | undefined;

function DocumentLink({ file, children }: { file: File; children: string }) {
  const [error, setError] = useState(false);
  const docx = file.name.endsWith(".docx");
  async function open() {
    // 只用明确的文件类型，避免不可信 HTML 在站点来源中打开。
    const bytes = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    if (docx ? bytes[0] !== 80 || bytes[1] !== 75 : String.fromCharCode(...bytes) !== "%PDF-") {
      setError(true);
      return;
    }
    const url = URL.createObjectURL(file.slice(0, file.size, docx
      ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf"));
    const a = document.createElement("a");
    a.href = url;
    if (docx) a.download = file.name;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  return <>
    <button className="inline-flex min-h-11 items-center gap-1.5 font-medium text-accent hover:underline"
      type="button" onClick={() => open().catch(() => setError(true))}>
      <FileText aria-hidden className="size-4" />{children}
    </button>
    {error && <p role="alert">文件暂时无法打开，请重新选择目录或直接从电脑打开。</p>}
  </>;
}

type AudioProps = { previous?: ListeningCue; onAudio: (value: ListeningCue) => void };

function Recording({ file, set, previous, onAudio }: AudioProps & { file: File; set: number }) {
  const player = useRef<HTMLAudioElement>(null);
  // Read the latest saved position once, when the selected file is ready. Playback updates
  // should never recreate the audio source or seek the player back to an earlier second.
  const startPosition = useEffectEvent(() => previous?.set === set && !previous.ended ? previous.seconds : 0);
  const report = useEffectEvent(onAudio);
  useEffect(() => {
    const element = player.current;
    if (!element) return;
    let started = false;
    let last = -1;
    function restore() {
      const seekTo = startPosition();
      if (element && seekTo > 0 && seekTo < element.duration) element.currentTime = seekTo;
    }
    function record() {
      if (!started || !element || !Number.isFinite(element.currentTime)) return;
      const seconds = Math.floor(element.currentTime);
      if (seconds > 7200 || (last === seconds && !element.ended)) return;
      last = seconds;
      report({ set, seconds, ended: element.ended });
    }
    function play() {
      started = true;
      record();
    }
    const url = URL.createObjectURL(file.slice(0, file.size, "audio/mpeg"));
    element.addEventListener("loadedmetadata", restore);
    element.addEventListener("playing", play);
    element.addEventListener("timeupdate", record);
    element.addEventListener("ended", record);
    element.src = url;
    return () => {
      element.removeEventListener("loadedmetadata", restore);
      element.removeEventListener("playing", play);
      element.removeEventListener("timeupdate", record);
      element.removeEventListener("ended", record);
      element.pause();
      element.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [file, set]);
  return <audio controls preload="metadata" ref={player} className="my-2 h-11 w-full" aria-label="本套听力录音" />;
}

export function LocalHandouts({ track, previous, onAudio }: AudioProps & { track: CourseTrack }) {
  const guide = COURSE_GUIDES[track];
  const [local, setLocal] = useState(() => selection);
  const [choice, chooseSet] = useState<number>();
  const set = choice ?? previous?.set ?? 1;
  const [audio, key] = listeningPaths(set);
  const recording = local?.get(audio);
  const answers = local?.get(key);
  const file = local?.get(`${guide.folder}/${guide.file}`);

  return <div className="text-sm leading-relaxed text-content-soft">
    <p className="[overflow-wrap:anywhere]">{guide.folder} / {guide.file}</p>
    {previous && <p className="mt-1 text-accent">上次录音 · {audioLabel(previous)}</p>}
    {local && !file && <p role="status" className="mt-1 text-warn">未找到这份讲义。选「26下」里的「六级」文件夹，也可直接用纸质版。</p>}
    {file && <DocumentLink file={file}>{file.name.endsWith(".docx") ? "另存 Word 讲义" : "打开讲义"}</DocumentLink>}
    {local && track === "listening" && <div className="mt-1 rounded-lg bg-surface p-3">
      <label className="flex items-center gap-3">讲义配套录音
        <select value={set} onChange={e => chooseSet(Number(e.target.value))}
          className="h-11 rounded-md border border-edge-strong bg-surface-raised px-3 text-content">
          {sets.map(n => <option key={n} value={n}>第 {n} 套</option>)}
        </select>
      </label>
      {recording ? <>
        <Recording file={recording} set={set} previous={previous} onAudio={onAudio} />
        <p className="text-xs leading-relaxed">保存练习时会记住最近播放的套号和位置。下次选择原文件夹即可续听。</p>
      </> : <p className="mt-2">未找到第 {set} 套录音。</p>}
      {answers && <details key={set}>
        <summary className="min-h-11 cursor-pointer py-3">已独立作答，核对本套答案</summary>
        <DocumentLink file={answers}>打开答案与听力原文</DocumentLink>
      </details>}
    </div>}
    <div className="flex flex-wrap items-center gap-x-4">
      <label className="relative inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md font-medium text-accent focus-within:ring-2">
        <FolderOpen aria-hidden className="size-4" />{local ? "换文件夹" : "选择本机「六级」文件夹"}
        <input type="file" {...{ webkitdirectory: "" }} multiple className="sr-only"
          onChange={event => {
            const found = new Map<string, File>();
            for (const item of Array.from(event.target.files ?? [])) {
              const path = item.webkitRelativePath.split("/").slice(1).join("/");
              if (files.has(path)) found.set(path, item);
            }
            event.target.value = "";
            selection = found;
            setLocal(found);
          }} />
      </label>
      {local && <button className="min-h-11" type="button" onClick={() => {
        selection = undefined;
        setLocal(undefined);
      }}>断开文件夹</button>}
    </div>
    {!local && <p className="text-xs">选填。文件仅在当前标签页使用，刷新后需重选。</p>}
  </div>;
}
