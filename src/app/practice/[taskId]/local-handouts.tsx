"use client";

import { useState } from "react";
import { FileAudio, FileText, FolderOpen } from "lucide-react";
import { audioLabel, COURSE_GUIDES, type CourseTrack } from "@/domain/course-guide";
import { studySession } from "@/lib/study-session";
import { LocalRecording } from "./local-recording";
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
let selection: { session?: string; files: Map<string, File> } | undefined;

function matchedSet(name: string) {
  const set = /^第\s*([1-5])\s*套\.mp3$/i.exec(name.normalize("NFKC"));
  return set ? Number(set[1]) : null;
}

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

export function LocalHandouts({ track, previous, onAudio }: AudioProps & { track: CourseTrack }) {
  const guide = COURSE_GUIDES[track];
  const [local, setLocal] = useState(() => selection?.session === studySession() ? selection?.files : undefined);
  const [single, setSingle] = useState<{ file: File; set: number | null }>();
  const [version, replaceFile] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const [choice, chooseSet] = useState<number>();
  const set = single?.set ?? choice ?? previous?.set ?? 1;
  const [audio, key] = listeningPaths(set);
  const recording = single?.file ?? local?.get(audio);
  const answers = single?.set === null ? undefined : local?.get(key);
  const file = local?.get(`${guide.folder}/${guide.file}`);

  return <div className="text-sm leading-relaxed text-content-soft">
    <p className="[overflow-wrap:anywhere]">{guide.folder} / {guide.file}</p>
    {previous && <p className="mt-1 text-accent">讲义录音 · {audioLabel(previous)}</p>}
    {local && !file && !recording && <p role="status" className="mt-1 text-warn">未找到这份讲义。选「26下」里的「六级」文件夹，也可直接用纸质版。</p>}
    {file && <DocumentLink file={file}>{file.name.endsWith(".docx") ? "另存 Word 讲义" : "打开讲义"}</DocumentLink>}
    {(local || single) && track === "listening" && <div className="mt-2 min-w-0 rounded-lg bg-surface p-3">
      {single && <p className="mb-2 truncate text-[13px] font-medium" title={single.file.name}>{single.file.name}</p>}
      <label className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 font-medium text-content">
        {single ? "关联讲义" : "讲义配套录音"}
        <select value={single ? single.set ?? "" : set} onChange={e => {
          if (single) setSingle({ ...single, set: e.target.value ? Number(e.target.value) : null });
          else chooseSet(Number(e.target.value));
        }} className="h-11 rounded-sm border border-edge-strong bg-surface-raised px-2 text-sm">
          {single && <option value="">独立录音</option>}
          {sets.map(n => <option key={n} value={n}>第 {n} 套</option>)}
        </select>
      </label>
      {recording ? <>
        <LocalRecording key={`${version}-${single ? single.set : set}`} file={recording}
          set={single ? single.set : set} previous={previous} onAudio={onAudio} />
        <p className="text-xs leading-relaxed">{single?.set === null
          ? "独立录音仅在本页播放。配套录音可先选套号，再播放并保存进度。"
          : "保存练习后，重选同一份录音可以续听。"}</p>
      </> : <p className="mt-2">未找到第 {set} 套录音，可以单独选择 MP3。</p>}
      {answers && <details key={set}>
        <summary className="min-h-11 cursor-pointer py-3">已独立作答，核对本套答案</summary>
        <DocumentLink file={answers}>打开答案与听力原文</DocumentLink>
      </details>}
    </div>}
    <div className="flex flex-wrap items-center gap-x-4">
      {track === "listening" && <label className="relative inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md font-medium text-accent focus-within:ring-2">
        <FileAudio aria-hidden className="size-4" />{single ? "更换 MP3" : "选择 MP3"}
        <input type="file" accept=".mp3,audio/mpeg" className="sr-only" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          if (!file.size || !/\.mp3$/i.test(file.name)) { setInvalid(true); return; }
          setInvalid(false);
          setSingle({ file, set: matchedSet(file.name) });
          replaceFile(old => old + 1);
        }} />
      </label>}
      {single && <button className="min-h-11" type="button" onClick={() => {
        setSingle(undefined);
        setInvalid(false);
      }}>移除录音</button>}
      <label className="relative inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md font-medium text-accent focus-within:ring-2">
        <FolderOpen aria-hidden className="size-4" />{local ? "换文件夹" : "选择「六级」文件夹"}
        <input type="file" {...{ webkitdirectory: "" }} multiple className="sr-only"
          onChange={event => {
            const found = new Map<string, File>();
            for (const item of Array.from(event.target.files ?? [])) {
              const path = item.webkitRelativePath.split("/").slice(1).join("/");
              if (files.has(path)) found.set(path, item);
            }
            event.target.value = "";
            if (!found.size) { setInvalid(true); return; }
            selection = { session: studySession(), files: found };
            setInvalid(false);
            setSingle(undefined);
            setLocal(found);
            chooseSet(undefined);
            replaceFile(old => old + 1);
          }} />
      </label>
      {local && <button className="min-h-11" type="button" onClick={() => {
        selection = undefined;
        setLocal(undefined);
      }}>断开文件夹</button>}
    </div>
    {invalid && <p role="alert" className="mb-1 text-[13px] text-warn">
      {track === "listening" ? "请选择有内容的 MP3，或包含配套资料的「六级」文件夹。" : "请选择包含配套讲义的「六级」文件夹。"}
    </p>}
    {!local && !single && <p className="text-xs leading-relaxed">文件仅在当前标签页使用，刷新后需重选。</p>}
  </div>;
}
