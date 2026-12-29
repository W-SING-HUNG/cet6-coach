// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LocalHandouts } from "@/app/practice/[taskId]/local-handouts";

const url = vi.fn(() => "blob:test");
const revoke = vi.fn();
beforeEach(() => {
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = url;
    static revokeObjectURL = revoke;
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function ready() {
  const element = screen.getByLabelText("本套听力录音") as HTMLAudioElement;
  Object.defineProperty(element, "duration", { value: 120, configurable: true });
  fireEvent.loadedMetadata(element);
  return element;
}

function load(name: string) {
  const file = new File(["sample"], name, { type: "audio/mpeg" });
  fireEvent.change(screen.getByLabelText(/选择 MP3|更换 MP3/), { target: { files: [file] } });
}

it("按套号续听，重复上报同一秒不会重建播放器或将录音、文件名写进书签", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  const view = (seconds: number) => <LocalHandouts track="listening" previous={{ set: 2, seconds, ended: false }} onAudio={change} />;
  const mounted = render(view(40));
  load("第２套.MP3");
  const audio = ready();
  expect(audio.currentTime).toBe(40);
  expect(change).not.toHaveBeenCalled();
  audio.currentTime = 41.4;
  fireEvent.playing(audio);
  fireEvent.timeUpdate(audio);
  expect(change).toHaveBeenCalledExactlyOnceWith({ set: 2, seconds: 41, ended: false });
  mounted.rerender(view(41));
  expect(audio.currentTime).toBe(41.4);
  expect(url).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "移除录音" }));
  expect(revoke).toHaveBeenCalledWith("blob:test");
  expect(screen.queryByLabelText("本套听力录音")).toBeNull();
});

it("独立音频不套用上一次的进度，手动关联后只记录所选套号", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(<LocalHandouts track="listening" previous={{ set: 1, seconds: 17, ended: false }} onAudio={change} />);
  load("我自己的材料.mp3");
  const audio = ready();
  expect(audio.currentTime).toBe(0);
  audio.currentTime = 27;
  fireEvent.playing(audio);
  expect(change).not.toHaveBeenCalled();
  await user.selectOptions(screen.getByLabelText("关联讲义"), "3");
  const third = ready();
  expect(third.currentTime).toBe(0);
  third.currentTime = 7.85;
  fireEvent.playing(third);
  expect(change).toHaveBeenCalledExactlyOnceWith({ set: 3, seconds: 7, ended: false });
  fireEvent.error(third);
  expect(screen.getByRole("alert").textContent).toContain("无法播放");
  await user.click(screen.getByRole("button", { name: "重新加载录音" }));
  const retry = ready();
  Object.defineProperty(retry, "error", { value: { message: "OnMediaSinkAudioError" } });
  fireEvent.error(retry);
  expect(screen.getByRole("alert").textContent).toContain("耳机或扬声器");
  load("第1套.mp3");
  expect(ready().currentTime).toBe(17);
});

it("精听循环只对当前录音生效，起止太近有提示，退出循环后能继续播放", async () => {
  const user = userEvent.setup();
  const click = (name: string) => user.click(screen.getByRole("button", { name }));
  render(<LocalHandouts track="listening" onAudio={vi.fn()} />);
  load("第1套.mp3");
  const audio = ready();
  audio.currentTime = 3;
  await click("回退 5 秒");
  expect(audio.currentTime).toBe(0);
  await click("精听");
  audio.currentTime = 10;
  await click("设起点");
  audio.currentTime = 10.2;
  await click("设终点");
  expect(screen.getByRole("alert").textContent).toContain("至少晚 1 秒");
  audio.currentTime = 12;
  await click("设终点");
  expect(audio.currentTime).toBe(10);
  expect(screen.getByText("循环 0:10 – 0:12")).toBeTruthy();
  Object.defineProperty(audio, "paused", { value: false, configurable: true });
  act(() => { audio.currentTime = 12; fireEvent.playing(audio); });
  expect(audio.currentTime).toBe(10);
  await click("停止循环");
  audio.currentTime = 12;
  fireEvent.playing(audio);
  expect(audio.currentTime).toBe(12);
  load("第2套.mp3");
  const next = ready();
  expect(next.currentTime).toBe(0);
  expect(screen.getByRole("button", { name: "精听" }).getAttribute("aria-expanded")).toBe("false");
});
