import { describe, expect, it } from "vitest";
import { audioLabel, COURSE_GUIDES } from "@/domain/course-guide";
import { decodeDrillDraft, initialDrillDraft, videoBookmark } from "@/app/practice/[taskId]/drill-draft";

describe("分项笔记的恢复范围", () => {
  it("允许半填的题号、停点和时间，不把缺失字段当成可以提交的结果", () => {
    const draft = initialDrillDraft("reading");
    const edited = {
      ...draft, entry: { ...draft.entry, paper: "练习卷", result: "wrong", cause: "scope" },
      attached: true, minutes: "", mode: "review", position: "讲义第八页",
      video: { id: COURSE_GUIDES.reading.videos[0].id, position: "08:", watched: false },
    };
    const decode = (input: unknown) => decodeDrillDraft(input, "reading", "reading", []);
    expect(decode(edited)).toEqual(edited);
    expect(videoBookmark("reading", edited.video).error).toBeTruthy();
    for (const change of [
      { video: { ...edited.video, id: "other" } }, { video: { ...edited.video, watched: 1 } },
      { entry: { ...edited.entry, cause: "pivot" } }, { entry: { ...edited.entry, result: "correct" } },
      { entry: { ...edited.entry, answer: "a".repeat(121) } }, { entry: undefined },
      { entry: { ...edited.entry, cause: "constructor" } }, { reflection: "a".repeat(161) },
      { choices: { unknown: "missed" } }, { mode: "other" }, { audio: { set: 1, seconds: 20, ended: false } },
      { audioFile: "example.mp3" },
    ]) expect(decode({ ...edited, ...change })).toBeNull();
    expect(decodeDrillDraft(edited, "listening", "listening", [])).toBeNull();
  });

  it("核对选择只属于当次列出的笔记，不能恢复已经改变的笔记或无关的纸质题", () => {
    const fields = { ...initialDrillDraft(), choices: { item: "missed" } };
    expect(decodeDrillDraft(fields, undefined, undefined, [{ id: "item" }])).toEqual(fields);
    expect(decodeDrillDraft(fields, undefined, undefined, [])).toBeNull();
    expect(decodeDrillDraft({ ...fields, attached: true }, undefined, undefined, [{ id: "item" }])).toBeNull();
  });

  it("讲解位置和录音位置分开保存，勾选已看完才记本讲完整时长", () => {
    const video = COURSE_GUIDES.listening.videos[0];
    const audio = { set: 3, seconds: 216, ended: false };
    const draft = { ...initialDrillDraft("listening", { stage: "practice", position: audioLabel(audio) }, audio),
      audio, video: { id: video.id, position: "01：02", watched: false } };
    expect(draft.position).toBe("");
    expect(decodeDrillDraft(draft, "listening", "listening", [])).toEqual(draft);
    expect(videoBookmark("listening", draft.video).mark).toEqual({ video: video.id, seconds: 62, watched: false });
    expect(videoBookmark("listening", { ...draft.video, watched: true }).mark?.seconds).toBe(video.seconds);
    expect(videoBookmark("listening", { ...draft.video, position: "99:00" }).error).toBeTruthy();
    expect(decodeDrillDraft({ ...draft, audio: { ...audio, seconds: 7201 } }, "listening", "listening", [])).toBeNull();
    expect(decodeDrillDraft({ ...draft, audio: { ...audio, set: 6 } }, "listening", "listening", [])).toBeNull();
  });
});
