#!/usr/bin/env node

import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { E2E_REVIEW_DB_PATH, E2E_REVIEW_PORT, E2E_REVIEW_CONTENT_ROOT } from "../e2e/config";
import { LOOPBACK_HOST } from "@/lib/loopback-guard";
import { spawnSync } from "node:child_process";
import { spawnNext } from "./spawn-next";
import { buildFixturePackage, writeFixturePackage } from "./paper-fixture";

// ------------------------------------------------------------------ 清库
if (process.env.E2E_RESET_DB === "1") {
  for (const suffix of ["", "-wal", "-shm"]) {
    const file = `${E2E_REVIEW_DB_PATH}${suffix}`;
    if (existsSync(file)) rmSync(file, { force: true });
  }
  rmSync(E2E_REVIEW_CONTENT_ROOT, { recursive: true, force: true });
}
mkdirSync(dirname(E2E_REVIEW_DB_PATH), { recursive: true });
mkdirSync(E2E_REVIEW_CONTENT_ROOT, { recursive: true });

process.env.CET6_CONTENT_ROOT = E2E_REVIEW_CONTENT_ROOT;
process.env.CET6_DB_PATH = E2E_REVIEW_DB_PATH;

// ------------------------------------------------- 写入**长文本**夹具并导入
/*
 * 只写一份卷子：布局测试关心的是布局，不是"库里有几份试卷"。
 * 多一份只会让 /practice 的列表更长，不会增加布局信息。
 */
const fixture = buildFixturePackage({
  id: "fixture-cet6-2024-12-set1-review",
  year: 2024,
  session: "December",
  variant: "set1",
  longForm: true,
});
writeFixturePackage(E2E_REVIEW_CONTENT_ROOT, "2024-December-set1-review", fixture);

const { getRepositories } = await import("@/repositories/sqlite");
const { runImport } = await import("@/services/paper-import");

const imported = runImport(getRepositories(), { dryRun: false });
console.log(`[review-server] 内容根: ${E2E_REVIEW_CONTENT_ROOT}`);
console.log(`[review-server] 长文本夹具导入: 写入 ${imported.written} 份`);
if (!imported.ok || imported.report.counts.rejected > 0) {
  console.error(`[review-server] 夹具导入失败`);
  process.exit(1);
}

// --------------------------------------------------- onboarding + 诊断
/*
 * 必须完成这两步，否则 `/today`、`/progress`、`/review` 会重定向到
 * onboarding / 诊断页，界面截图就会拍到别的页面（实测踩过：
 * 真实实例只做 onboarding，`/today` 拍到的是诊断页）。
 * 复用既有的 seed 脚本，不新写一套状态构造逻辑。
 */
for (const script of ["seed-onboard.ts", "seed-diagnostic.ts"]) {
  console.log(`[review-server] 构造测试状态：${script}`);
  const step = spawnSync(
    process.execPath,
    ["--experimental-transform-types", "--import", "./scripts/alias-loader.mjs", `scripts/${script}`],
    { stdio: "inherit", env: process.env },
  );
  if (step.status !== 0) {
    console.error(`[review-server] ${script} 失败`);
    process.exit(1);
  }
}

// ------------------------------------------------------------------ 启动
console.log(`[review-server] DB: ${E2E_REVIEW_DB_PATH}`);
console.log(`[review-server] PORT: ${E2E_REVIEW_PORT}`);

// CET6_LOCAL_ORIGIN 让"精确同一来源"守卫知道本实例的可信来源
const result = spawnNext("start", E2E_REVIEW_PORT, {
  stdio: "inherit",
  env: { ...process.env, CET6_LOCAL_ORIGIN: `http://${LOOPBACK_HOST}:${E2E_REVIEW_PORT}` },
});
process.exit(result.status ?? 0);
