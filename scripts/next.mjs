#!/usr/bin/env node

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

/** 本仓库要求的遥测设置（**唯一实现**）。 */
export const TELEMETRY_OFF_ENV = "NEXT_TELEMETRY_DISABLED";

/** 给子进程注入的环境补丁。 */
export function telemetryOffEnv() {
  return { [TELEMETRY_OFF_ENV]: "1" };
}

/**
 * 解析 `next` 的可执行入口。
 *
 * 刻意**不**用 `pnpm exec next`：那要多起一层 pnpm 与 shell，
 * 而且把 env 传递交给 shell —— 而 shell 的行为跨平台不一致。
 * 直接 require Next 自己的 bin 更短、更快、更可预测。
 */
function resolveNextBin() {
  return require.resolve("next/dist/bin/next");
}

/**
 * 启动 Next，并返回真实的子进程供调用方控制生命周期。
 * 遥测设置始终优先于调用方传入的环境变量。
 */
export function spawnNextProcess(argv, { stdio = "inherit", env = {} } = {}) {
  return spawn(process.execPath, [resolveNextBin(), ...argv], {
    stdio,
    env: { ...process.env, ...env, ...telemetryOffEnv() },
  });
}

async function main(argv) {
  const withAccounts = argv.includes("--accounts");
  const args = argv.filter(arg => arg !== "--accounts");
  const port = args[args.lastIndexOf("-p") + 1];
  if (withAccounts && (!/^\d+$/.test(port) || !["dev", "start"].includes(args[0]))) {
    throw Error("请用本机账号版启动命令。");
  }
  const env = withAccounts ? (await import("./member-start.mjs")).accountLaunch(port) : {};
  const child = spawnNextProcess(args, { env });
  child.on("exit", (code, signal) => {
    // 被信号杀死时（Ctrl+C / SIGTERM）用 130，与 shell 的惯例一致。
    if (signal) process.exit(130);
    process.exit(code ?? 0);
  });
}

if (isMainModule()) {
  const argv = process.argv.slice(2);
  if (argv.length === 0) {
    console.error(
      "[next.mjs] 用法：node scripts/next.mjs <next 子命令> [参数…]\n" +
        "例：node scripts/next.mjs dev -H 127.0.0.1 -p 3100",
    );
    process.exit(2);
  }
  await main(argv);
}
// 被 import 时只提供工具，调用方决定是否启动 Next。

/**
 * 判断本文件是不是**直接执行**的入口。
 *
 * 用 `import.meta.url` 与 `process.argv[1]` 比较，而不是 `require.main` ——
 * 后者在 ESM 里是 `undefined`。
 */
function isMainModule() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}
