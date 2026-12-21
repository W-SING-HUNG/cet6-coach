#!/usr/bin/env node
/** 个人电脑启动入口。使用项目自带 Next 封装，保持运行目录、来源和数据路径一致。 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import brand from "../src/brand.json" with { type: "json" };
import { spawnNextProcess } from "./next.mjs";
import { backupErrorMessage, defaultStudyPath, saveStudySnapshot } from "./study-backup.mjs";

const ENTRY = fileURLToPath(import.meta.url);
const HOST = "127.0.0.1";
const accounts = process.argv.includes("--accounts");
export const PORT = accounts ? 3110 : 3100;
const ORIGIN = "http://" + HOST + ":" + PORT;
const STAMP = ".next/coach-launch.json";
const windows = process.platform === "win32";
const read = (root, name) => readFileSync(join(root, name), "utf8");

export function checkRuntime(version, manager) {
  const major = Number.parseInt(version, 10);
  if (!Number.isInteger(major) || major < 24) throw Error("请安装 Node.js 24 或更高版本，重新打开启动器。");
  if (!/^pnpm@\d+\.\d+\.\d+$/.test(manager)) throw Error("项目未指定确切的 pnpm 版本，请检查 package.json。");
}

export function dependenciesReady(root, pkg) {
  try {
    const lock = (name) => read(root, name).replaceAll("\r\n", "\n");
    if (lock("pnpm-lock.yaml") !== lock("node_modules/.pnpm/lock.yaml")) return false;
    return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
      .every((name) => existsSync(join(root, "node_modules", name, "package.json"))) &&
      JSON.parse(read(root, "node_modules/next/package.json")).version === pkg.dependencies.next;
  } catch {
    return false;
  }
}

function prepare(root, pkg) {
  if (dependenciesReady(root, pkg)) return;
  const pin = pkg.packageManager;
  console.log("正在按版本清单准备依赖，首次运行需要联网。请保持此窗口打开。");
  const options = { shell: true, env: { ...process.env, NODE_ENV: "development", COREPACK_ENABLE_NETWORK: "0" } };
  const pnpm = spawnSync("pnpm --version", { ...options, encoding: "utf8" });
  // 只允许经 checkRuntime 校验过的精确版本。命令参数中没有目录名或用户输入。
  const tool = pnpm.status === 0 && pnpm.stdout.trim() === pin.slice(5)
    ? "pnpm" : "npm exec --yes --package=" + pin + " -- pnpm";
  const result = spawnSync(tool + " install --frozen-lockfile", { ...options, stdio: "inherit" });
  if (result.status !== 0 || !dependenciesReady(root, pkg)) {
    throw Error("依赖未准备好。请检查网络和磁盘空间，确认已安装含 npm 的 Node.js，再重新启动。");
  }
}

function files(root, folder) {
  return readdirSync(join(root, folder), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort();
}

function fingerprint(paths, context) {
  const hash = createHash("sha256").update(JSON.stringify(context));
  for (const path of paths) {
    const data = readFileSync(path);
    hash.update(JSON.stringify([path, data.length])).update(data);
  }
  return hash.digest("hex");
}

/** 只检查构建输入。学习记录、私有试卷、日志、普通文档均不参与。 */
export function buildKey(root) {
  const inputs = ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "next.config.ts",
    "postcss.config.mjs", "tsconfig.json", "scripts/next.mjs"];
  const envChanges = [".env", ".env.local", ".env.production", ".env.production.local"].map((name) => {
    const info = statSync(join(root, name), { throwIfNoEntry: false });
    return info && [info.size, info.mtimeMs];
  });
  return fingerprint([
    ...inputs.map((name) => join(root, name)), ...files(root, "src"), ...files(root, "public"),
  ], [process.version, process.platform, process.arch, envChanges]);
}

function buildOutput(root) {
  const id = read(root, ".next/BUILD_ID").trim();
  const required = JSON.parse(read(root, ".next/required-server-files.json"));
  const runtimeFiles = required.files.map((name) => join(root, name));
  const prefix = join(root, ".next") + sep;
  if (!id || required.appDir !== root || !runtimeFiles.length ||
      !runtimeFiles.every((name) => name.startsWith(prefix) && existsSync(name))) {
    throw Error("构建目录或运行文件不匹配。");
  }
  // Next 在访问应用清单后才写入 route-cache。它不属于需要校验的构建产物。
  const routeCache = join(root, ".next/server/route-cache") + sep;
  const serverFiles = files(root, ".next/server").filter((name) => !name.startsWith(routeCache) && /\.(js|body)$/.test(name));
  const assets = files(root, ".next/static");
  if (!serverFiles.length || !assets.length) throw Error("构建文件不完整。");
  return fingerprint([...runtimeFiles, ...serverFiles, ...assets], id);
}

export function canReuseBuild(root, key) {
  try {
    const stamp = JSON.parse(read(root, STAMP));
    return stamp.key === key && stamp.output === buildOutput(root);
  } catch {
    return false;
  }
}

export function recordBuild(root, key) {
  if (buildKey(root) !== key) throw Error("构建期间程序文件有变化，请重新启动。");
  writeFileSync(join(root, STAMP), JSON.stringify({ key, output: buildOutput(root) }));
}

/** 准备期间占住端口，避免重复双击时并发安装、构建。不连接已在使用的端口。 */
export async function reservePort(port) {
  const server = createServer((socket) => socket.destroy());
  server.listen({ host: HOST, port, exclusive: true });
  try {
    await once(server, "listening");
  } catch (error) {
    if (error.code === "EADDRINUSE") {
      throw Error("端口 " + port + " 已被占用。请查看是否已打开启动窗口，或关闭占用该端口的程序后重试。");
    }
    throw error;
  }
  return server;
}

// 守住启动端口后、首次打开应用或自动迁移前，为既有学习记录留一份可还原副本。
/** @param {string} root @param {{CET6_DB_PATH?: string}} [env] */
export function backupBeforeLaunch(root, env = process.env) {
  try {
    if (!defaultStudyPath(root, env)) return "custom";
    const now = Date.now();
    return saveStudySnapshot(root, now) ? String(now) : "pending";
  } catch (error) {
    throw Error("启动前备份未完成，为保护记录已暂停启动。" + backupErrorMessage(error));
  }
}

function backupWhileRunning(root) {
  try { saveStudySnapshot(root); } catch (error) {
    console.warn("本次自动备份未完成。" + backupErrorMessage(error));
  }
}

async function prepareBuild(root, pkg) {
  const guard = await reservePort(PORT);
  try {
    const backup = accounts ? "accounts" : backupBeforeLaunch(root);
    if (backup === "custom") console.log("使用自定义学习库。请自行备份，默认库不受影响。");
    prepare(root, pkg);
    const key = buildKey(root);
    if (canReuseBuild(root, key)) return backup;
    console.log("首次启动或程序有更新，正在构建。请等待完成。");
    const [code] = await once(spawnNextProcess(["build"], { env: { NODE_ENV: "production" } }), "exit");
    if (code !== 0) throw Error("构建失败。请保留上方的错误信息，修复后重新启动。");
    recordBuild(root, key);
    return backup;
  } finally {
    await new Promise((resolve) => guard.close(resolve));
  }
}

// 启动后只请求本机，禁止跟随其他服务的重定向。
async function waitForApp(signal) {
  for (let attempt = 0; attempt < 100; attempt++) {
    await sleep(250, undefined, { signal });
    const options = { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]), redirect: "manual" };
    let manifest;
    try {
      manifest = await fetch(ORIGIN + "/manifest.webmanifest", options);
    } catch (error) {
      if (error.cause?.code === "ECONNREFUSED") continue;
      throw error;
    }
    if (!manifest.ok || (await manifest.json()).name !== brand.name) throw Error("未确认应用身份，请检查本机端口。");
    const home = await fetch(ORIGIN + "/", options);
    await home.body?.cancel();
    const location = home.headers.get("location");
    const destinations = accounts ? ["/login"] : ["/today", "/diagnostic", "/onboarding"];
    if (home.status !== 307 || !destinations.includes(location)) {
      throw Error("应用首页暂时无法使用。请保留上方的错误信息，不要删除学习数据。");
    }
    return;
  }
  throw Error("启动超时。请查看上方提示并重新启动。");
}

async function start() {
  const root = dirname(dirname(ENTRY));
  process.chdir(root);
  const pkg = JSON.parse(read(root, "package.json"));
  checkRuntime(process.versions.node, pkg.packageManager);
  const backup = await prepareBuild(root, pkg);
  console.log(`正在启动 ${brand.name}…`);
  const mode = accounts ? (await import("./member-start.mjs")).accountLaunch(PORT) : { SUMMIT_MODE: "personal" };
  const server = spawnNextProcess(["start", "-H", HOST, "-p", String(PORT)],
    { env: { ...mode, NODE_ENV: "production", CET6_LOCAL_ORIGIN: ORIGIN, SUMMIT_STARTUP_BACKUP: backup } });
  const done = once(server, "exit");
  let timer;
  const controller = new AbortController();
  const stop = () => { if (server.exitCode === null && !server.signalCode) server.kill(); };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  try {
    await Promise.race([waitForApp(controller.signal), done.then(() => { throw Error("服务已提前退出。"); })]);
    if (!accounts && backup !== "custom") {
      timer = setInterval(() => backupWhileRunning(root), 15 * 60_000).unref();
    }
    console.log(`${brand.name} 已就绪。请在本机浏览器打开 ${ORIGIN}\n学习时保持此窗口打开。按 Ctrl+C 停止。`);
    if (windows && process.argv.includes("--open")) {
      spawnSync("cmd.exe", ["/d", "/c", "start", ORIGIN], { windowsHide: true });
    }
    const [code] = await done;
    if (timer) {
      clearInterval(timer);
      try {
        const guard = await reservePort(PORT);
        try { backupWhileRunning(root); } finally { guard.close(); }
      } catch { console.warn("端口已被占用，已跳过退出时的备份。"); }
    }
    process.exitCode = code ?? 0;
  } finally {
    clearInterval(timer);
    controller.abort();
    stop();
    process.removeListener("SIGTERM", stop);
    process.removeListener("SIGINT", stop);
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === ENTRY) {
  start().catch((error) => {
    console.error(`${brand.name} 启动失败。`, error.message);
    process.exitCode = 1;
  });
}
