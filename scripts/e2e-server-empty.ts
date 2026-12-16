#!/usr/bin/env node

import { existsSync, rmSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { E2E_EMPTY_DB_PATH, E2E_EMPTY_PORT, E2E_EMPTY_CONTENT_ROOT } from "../e2e/config";
import { LOOPBACK_HOST } from "@/lib/loopback-guard";
import { spawnNext } from "./spawn-next";

if (process.env.E2E_RESET_DB === "1") {
  for (const suffix of ["", "-wal", "-shm"]) {
    const file = `${E2E_EMPTY_DB_PATH}${suffix}`;
    if (existsSync(file)) rmSync(file, { force: true });
  }
  // 明确删掉内容根：本实例要验证的正是"目录都不存在"
  rmSync(E2E_EMPTY_CONTENT_ROOT, { recursive: true, force: true });
}

mkdirSync(dirname(E2E_EMPTY_DB_PATH), { recursive: true });

process.env.CET6_CONTENT_ROOT = join(E2E_EMPTY_CONTENT_ROOT, "not-created");
process.env.CET6_DB_PATH = E2E_EMPTY_DB_PATH;
process.env.PORT = String(E2E_EMPTY_PORT);

console.log(`[e2e-server-empty] 内容根（刻意不存在）: ${process.env.CET6_CONTENT_ROOT}`);
console.log(`[e2e-server-empty] DB: ${E2E_EMPTY_DB_PATH}`);
console.log(`[e2e-server-empty] PORT: ${E2E_EMPTY_PORT}`);

// CET6_LOCAL_ORIGIN 让"精确同一来源"守卫知道本实例的可信来源
const result = spawnNext("start", E2E_EMPTY_PORT, {
  stdio: "inherit",
  env: { ...process.env, CET6_LOCAL_ORIGIN: `http://${LOOPBACK_HOST}:${E2E_EMPTY_PORT}` },
});

process.exit(result.status ?? 0);
