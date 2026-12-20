import type { Bookmark, DrillHistory } from "./drill-work";
import type { Skill } from "./types";

export type CourseTrack = Skill | "recall";
export interface CourseVideo {
  id: string;
  topic: string;
  seconds: number;
}

function video(id: string, topic: string, seconds: number): CourseVideo {
  return { id, topic, seconds };
}

// 只列出已核对编号与时长的公开选讲。讲义、听力套号、视频讲次各自独立。
export const COURSE_GUIDES: Record<CourseTrack, {
  label: string; folder: string; file: string; series: number; videos: CourseVideo[];
}> = {
  reading: {
    label: "阅读", folder: "3.阅读", file: "2026下半年六级阅读讲义.pdf", series: 9012048,
    videos: [
      video("BV1Zutz62EBY", "社交媒体与心理健康", 2601),
      video("BV1UUYU6zEr6", "G20", 2269),
      video("BV1Xaet69EKg", "自制力与自律", 2344),
      video("BV14PhX6uEch", "青少年社交媒体", 2105),
      video("BV1Fva26mExz", "图像生成与艺术版权", 2366),
      video("BV1omps6dEPZ", "非洲供电", 2089),
    ],
  },
  listening: {
    label: "听力", folder: "4.听力", file: "2026下六级听力讲义.pdf", series: 8989593,
    videos: [
      video("BV1uqt36REX9", "基本做题方法", 2594),
      video("BV1gQtJ67ESs", "长对话同义替换", 2517),
      video("BV1Pttd6zEyg", "篇章信息加工 ①", 2436),
      video("BV1cjbM6iEvr", "篇章信息加工 ②", 2442),
      video("BV1XcbG6wEXi", "篇章信息加工 ③", 2112),
      video("BV1u4Y46LE2e", "篇章关键信息", 2077),
    ],
  },
  translation: {
    label: "翻译", folder: "5.翻译", file: "2026下半年翻译练习.pdf", series: 9510497,
    videos: [
      video("BV1NN4q6UEEG", "翻译步骤 · 无人机", 1738),
      video("BV112sV61E8z", "电子商务", 1832),
      video("BV1vMsq6fEAC", "远程医疗", 1673),
    ],
  },
  writing: {
    label: "写作", folder: "6.写作", file: "2026下半年六级作文模板.pdf", series: 9477556,
    videos: [
      video("BV1Hs4F6gEHB", "作文结构", 1179),
      video("BV1eJ4g6WEPT", "段落表达替换", 2430),
      video("BV1Uasn6MEho", "真题带练", 1282),
    ],
  },
  recall: {
    label: "词汇", folder: "2.词汇", file: "2026年下半年四六级词汇课讲义_任一瑞.docx", series: 8822813,
    videos: [
      video("BV17jgn6EEvL", "生物钟", 1716),
      video("BV11dgK6sEhz", "运动对大脑的好处", 1457),
      video("BV1o3b16YEkx", "细菌耐药性", 1376),
      video("BV1fxbY6vE9e", "空气污染", 1921),
    ],
  },
};

export const COURSE_TRACKS = Object.keys(COURSE_GUIDES) as CourseTrack[];

export function videoClock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function videoLink(video: CourseVideo, seconds = 0) {
  return `https://www.bilibili.com/video/${video.id}/${seconds ? `?t=${seconds}` : ""}`;
}

export function seriesLink(track: CourseTrack) {
  return `https://space.bilibili.com/11021614/lists/${COURSE_GUIDES[track].series}?type=season`;
}

export function validBookmark(track: string, mark: Bookmark) {
  const subject = COURSE_TRACKS.find(key => key === track);
  const item = subject && COURSE_GUIDES[subject].videos.find(v => v.id === mark.video);
  return Boolean(item && Number.isSafeInteger(mark.seconds) && (mark.watched
    ? mark.seconds === item.seconds : mark.seconds > 0 && mark.seconds < item.seconds));
}

export function courseProgress(rows: DrillHistory[], track: CourseTrack) {
  const marks: Record<string, Bookmark> = {};
  const { videos } = COURSE_GUIDES[track];
  let latest: string | undefined;
  for (const { contentId, bookmark } of rows) {
    if (contentId !== track || !bookmark || !validBookmark(track, bookmark)) continue;
    marks[bookmark.video] = bookmark;
    latest = bookmark.video;
  }
  const next = latest && !marks[latest].watched ? videos.find(v => v.id === latest)
    : videos.find(v => !marks[v.id]?.watched);
  const audio = track === "listening"
    ? rows.findLast(row => row.contentId === track && row.audio)?.audio : undefined;
  return { marks, next, audio, watched: videos.filter(v => marks[v.id]?.watched).length };
}

export function audioLabel(cue: NonNullable<DrillHistory["audio"]>) {
  return `第 ${cue.set} 套 · ${cue.ended ? "已听完" : videoClock(cue.seconds)}`;
}

export type CourseProgress = ReturnType<typeof courseProgress>;
