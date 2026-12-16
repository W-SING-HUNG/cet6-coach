#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { E2E_PLANNED_REVIEW_BASE_URL, E2E_PLANNED_REVIEW_CONTENT_ROOT, E2E_PLANNED_REVIEW_DB_PATH, E2E_PLANNED_REVIEW_PORT } from "../e2e/config";
import { studyAvailability } from "@/domain/study-availability";
import { addDays, todayISO } from "@/lib/date";
import { buildFixturePackage, writeFixturePackage } from "./paper-fixture";
import { spawnNext } from "./spawn-next";

if (process.env.E2E_RESET_DB === "1") {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${E2E_PLANNED_REVIEW_DB_PATH}${suffix}`, { force: true });
  rmSync(E2E_PLANNED_REVIEW_CONTENT_ROOT, { recursive: true, force: true });
}
mkdirSync(E2E_PLANNED_REVIEW_CONTENT_ROOT, { recursive: true });
process.env.CET6_DB_PATH = E2E_PLANNED_REVIEW_DB_PATH;
process.env.CET6_CONTENT_ROOT = E2E_PLANNED_REVIEW_CONTENT_ROOT;

const preferences = { weekdayMinutes: 20, weekendMinutes: 20, weeklyRestDay: null };
// 这条场景需要训练日；用不同的本地时区避免在春节当天误测成休息流程。
for (const zone of ["UTC", "Etc/GMT+12", "Pacific/Kiritimati"]) {
  process.env.TZ = zone;
  if (studyAvailability(todayISO(), preferences).minutes > 0) break;
}

const paperId = "fixture-cet6-2024-12-planned-review";
writeFixturePackage(E2E_PLANNED_REVIEW_CONTENT_ROOT, "planned-review", buildFixturePackage({ id: paperId }));

const { getRepositories } = await import("@/repositories/sqlite");
const { completeOnboarding, DEFAULT_ONBOARDING } = await import("@/services/onboarding");
const { runImport } = await import("@/services/paper-import");
const { getPaperDetail } = await import("@/services/papers");
const { scheduleReadingRetests } = await import("@/services/reading-retest");

const repos = getRepositories();
const imported = runImport(repos, { dryRun: false });
if (!imported.ok || imported.report.counts.rejected > 0) throw new Error("复做夹具导入失败");
const profile = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, ...preferences });
if (!profile.ok) throw new Error(profile.error);
repos.learner.updatePreferences(profile.profile.id, preferences);

const paper = getPaperDetail(repos, paperId);
const section = paper?.content?.sections.find(({ type }) => type === "reading.careful_reading");
const group = section?.groups[0];
if (!paper || !section || !group || group.questions.length < 3) throw new Error("缺少三道阅读复做夹具题");

scheduleReadingRetests(repos, profile.profile.id, "test_fixture", group.questions.slice(0, 3).map((question) => ({
  paperId,
  contentVersion: paper.record.contentVersion,
  sectionId: section.id,
  groupId: group.id,
  questionId: question.id,
  questionNumber: question.number,
  outcome: "incorrect",
})), addDays(todayISO(), -1));

const diagnostic = spawnSync(process.execPath, [
  "--experimental-transform-types", "--import", "./scripts/alias-loader.mjs", "scripts/seed-diagnostic.ts",
], { stdio: "inherit", env: process.env });
if (diagnostic.status !== 0) throw new Error("复做夹具诊断失败");

// 为跨日复练预先完成一轮学习。只作用于此场景的隔离数据库。
const { answerCoach } = await import("@/services/coach");
const yesterday = addDays(todayISO(), -1);
const lessonId = "listening-detail";
if (!repos.coach.get(profile.profile.id, lessonId)) {
  for (const answered of [0, 1]) {
    const result = answerCoach(repos, profile.profile.id, yesterday, {
      id: lessonId, date: yesterday, answered, choice: 3,
    });
    if (!result.ok) throw new Error("隔日复练夹具准备失败");
  }
}

const server = spawnNext("start", E2E_PLANNED_REVIEW_PORT, {
  env: { CET6_LOCAL_ORIGIN: E2E_PLANNED_REVIEW_BASE_URL },
});
process.exit(server.status ?? 1);
