import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as sqlite from "@/repositories/sqlite";
import MocksPage from "@/app/plan/mocks/page";
import { createTestDb } from "@/db/client";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { startStudyCycle } from "@/services/study-cycle";

const today = "2027-01-12";
const tomorrow = "2027-01-13";
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(today + "T12:00:00"));
});
afterEach(() => vi.useRealTimers());

function counts(html: string) {
  return html.replace(/<[^>]*>/g, "").match(/\d+ \/ (?:25|30)/g);
}

function setup(db: ReturnType<typeof createTestDb>, targetScore = 600) {
  const repos = sqlite.createSqliteRepositories(db);
  const profile = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, targetScore, examCountdownPaused: true });
  if (!profile.ok) throw new Error(profile.error);
  return { repos, id: profile.profile.id };
}

it("尚未开始时可预览本人目标的验收标准，查看不会替用户开计划", async () => {
  using db = createTestDb();
  const { repos, id } = setup(db);
  using mock = vi.spyOn(sqlite, "getRepositories").mockReturnValue(repos);
  const html = renderToStaticMarkup(await MocksPage());
  expect(mock).toHaveBeenCalled();
  expect(html).toContain("/plan#start-cycle");
  expect(counts(html)).toEqual(["23 / 25", "27 / 30"]);
  expect(html).not.toContain('id="mock-log"');
  expect(repos.studyCycles.getLatest(id)).toBeNull();
});

it("四周阅读在预约和开始后分别提供可行的下一步", async () => {
  using db = createTestDb();
  const { repos, id } = setup(db, 500);
  using mock = vi.spyOn(sqlite, "getRepositories").mockReturnValue(repos);
  expect(startStudyCycle(repos, id, tomorrow, today)).toEqual({ ok: true });
  const preview = renderToStaticMarkup(await MocksPage());
  expect(preview).toContain("已预约四周阅读");
  expect(counts(preview)).toEqual(["20 / 25", "24 / 30"]);
  vi.setSystemTime(new Date(tomorrow + "T12:00:00"));
  const active = renderToStaticMarkup(await MocksPage());
  expect(active).toContain("本轮四周阅读到");
  expect(active).toContain("查看本轮计划");
  expect(active).not.toContain('id="mock-log"');
  expect(mock).toHaveBeenCalledTimes(2);
});

it("寒假强化的登记按钮在开始日才出现，前后沿用同一套验收标准", async () => {
  using db = createTestDb();
  const { repos, id } = setup(db);
  using mock = vi.spyOn(sqlite, "getRepositories").mockReturnValue(repos);
  expect(startStudyCycle(repos, id, tomorrow, today, undefined, {
    minutes: 180, endOn: "2027-02-23",
  })).toEqual({ ok: true });
  const preview = renderToStaticMarkup(await MocksPage());
  expect(preview).toContain("起可以登记本轮成绩");
  expect(preview).not.toContain('aria-controls="mock-form"');
  vi.setSystemTime(new Date(tomorrow + "T12:00:00"));
  const active = renderToStaticMarkup(await MocksPage());
  expect(active).toContain('aria-controls="mock-form"');
  expect(active).not.toContain("起可以登记本轮成绩");
  for (const html of [preview, active]) {
    expect(html).toContain("整卷验收标准");
    expect(counts(html)).toEqual(["23 / 25", "27 / 30"]);
  }
  expect(mock).toHaveBeenCalledTimes(2);
});
