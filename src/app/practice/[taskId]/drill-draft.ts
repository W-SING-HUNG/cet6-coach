import { z } from "zod";
import { audioLabel, COURSE_GUIDES, videoClock, type CourseTrack } from "@/domain/course-guide";
import type { Bookmark, Continuation, ListeningCue } from "@/domain/drill-work";
import { PAPER_CAUSES, PAPER_RESULTS, type PaperCause, type PaperPractice } from "@/domain/paper-practice";
import { SKILLS, type Skill } from "@/domain/types";

const paper = z.strictObject({
  skill: z.enum(SKILLS), paper: z.string().max(80), question: z.string().max(40),
  result: z.custom<PaperPractice["result"]>(v => typeof v === "string" && Object.hasOwn(PAPER_RESULTS, v)),
  cause: z.custom<PaperCause>(v => typeof v === "string" && Object.hasOwn(PAPER_CAUSES, v)).optional(),
  answer: z.string().max(120).optional(), expected: z.string().max(120).optional(),
});

const shape = z.strictObject({
  reviewing: z.boolean(),
  mode: z.enum(["done", "practice", "review"]),
  minutes: z.string().max(12).nullable(),
  position: z.string().max(80),
  reflection: z.string().max(160),
  nextDraft: z.string().max(160).nullable(),
  attached: z.boolean(),
  entry: paper.optional(),
  intent: z.enum(["auto", "pin", "journal"]),
  choices: z.record(z.string(), z.enum(["recalled", "missed"])),
  video: z.strictObject({ id: z.string().max(16), position: z.string().max(6), watched: z.boolean() }).optional(),
  audio: z.strictObject({
    set: z.number().int().min(1).max(5), seconds: z.number().int().min(0).max(7200), ended: z.boolean(),
  }).optional(),
});

export type DrillDraft = z.infer<typeof shape>;
export type EditDrill = (patch: Partial<DrillDraft>) => void;
export type VideoDraft = NonNullable<DrillDraft["video"]>;

export function initialDrillDraft(skill?: Skill, initial?: Continuation, previous?: ListeningCue): DrillDraft {
  const autoPosition = previous && initial?.position === audioLabel(previous);
  return {
    mode: "done", reviewing: false, minutes: null, position: autoPosition ? "" : initial?.position ?? "",
    reflection: initial?.reflection ?? "", nextDraft: initial?.nextStep ?? "",
    attached: Boolean(initial?.paper), entry: initial?.paper ?? (skill
      ? { skill, paper: "", question: "", result: "pending" } : undefined),
    intent: "auto", choices: {},
  };
}

/** Only learner input is stored. Check it against today's exercise before restoring it. */
export function decodeDrillDraft(
  raw: unknown, skill: Skill | undefined, track: CourseTrack | undefined, reminders: { id: string }[],
): DrillDraft | null {
  const result = shape.safeParse(raw);
  if (!result.success) return null;
  const draft = result.data;
  const { entry, video, mode, audio, choices } = draft;
  if (entry?.skill !== skill || (!skill && (draft.attached || mode !== "done" || draft.reviewing))) return null;
  if (entry?.cause && (PAPER_CAUSES[entry.cause].skill !== skill ||
    (entry.result !== "wrong" && entry.result !== "unsure"))) return null;
  if (Object.keys(choices).some(id => !reminders.some(item => item.id === id))) return null;
  if (video && (!track || !COURSE_GUIDES[track].videos.some(item => item.id === video.id))) return null;
  if (audio && (skill !== "listening" || track !== "listening")) return null;
  return draft;
}

export function videoBookmark(track?: CourseTrack, video?: VideoDraft): { mark?: Bookmark; error?: string } {
  if (!track || !video) return {};
  const current = COURSE_GUIDES[track].videos.find(item => item.id === video.id);
  if (!current) return {};
  const text = video.position.trim();
  if (!video.watched && !text) return {};
  const time = /^(\d{1,3})(?:[:：]([0-5]\d))?$/.exec(text);
  const seconds = video.watched ? current.seconds : time ? Number(time[1]) * 60 + Number(time[2] ?? 0) : 0;
  if (!seconds || (!video.watched && seconds >= current.seconds)) {
    return { error: `请填本讲 ${videoClock(current.seconds)} 以内的时间，如 08:30。看完请勾选本讲已看完。` };
  }
  return { mark: { video: video.id, seconds, watched: video.watched } };
}
