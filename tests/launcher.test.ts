import { createServer } from "node:net";
import { once } from "node:events";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildKey, canReuseBuild, checkRuntime, dependenciesReady, recordBuild, reservePort,
} from "../scripts/launch.mjs";

let root: string;
const pkg = { packageManager: "pnpm@12.4.2", dependencies: { next: "16.4.2" }, devDependencies: {} };

function put(path: string, value: string) {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, value);
}

function compiled() {
  put(".next/BUILD_ID", "abc");
  put(".next/required-server-files.json", JSON.stringify({ appDir: root, files: [".next/routes-manifest.json"] }));
  put(".next/routes-manifest.json", "{}");
  put(".next/server/app/page.js", "page");
  put(".next/static/chunks/main.js", "js");
  const key = buildKey(root);
  recordBuild(root, key);
  return key;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "CET 6 启动 "));
  put("src/app/page.tsx", "home");
  put("public/sw.js", "offline");
  put("scripts/next.mjs", "next wrapper");
  put("package.json", JSON.stringify(pkg));
  put("pnpm-lock.yaml", "lock-v1\n");
  for (const name of ["pnpm-workspace.yaml", "next.config.ts", "postcss.config.mjs", "tsconfig.json"]) put(name, "");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("本机启动器", () => {
  it("拒绝旧版 Node 和未指定精确版本的包管理器", () => {
    expect(() => checkRuntime("22.18.0", pkg.packageManager)).toThrow("Node.js");
    expect(() => checkRuntime("24.0.0", "pnpm@latest")).toThrow("pnpm");
    expect(() => checkRuntime("24.0.0", pkg.packageManager)).not.toThrow();
  });

  it("依赖缺失或安装记录和锁文件不一致时需准备依赖，忽略 Windows 换行差异", () => {
    expect(dependenciesReady(root, pkg)).toBe(false);
    put("node_modules/.pnpm/lock.yaml", "lock-v1\r\n");
    put("node_modules/next/package.json", JSON.stringify({ version: pkg.dependencies.next }));
    expect(dependenciesReady(root, pkg)).toBe(true);
    expect(dependenciesReady(root, { ...pkg, dependencies: { next: "16.3.0" } })).toBe(false);
    put("pnpm-lock.yaml", "lock-v2\n");
    expect(dependenciesReady(root, pkg)).toBe(false);
  });

  it("首次构建才创建标记，后续学习记录和私有内容变动不触发构建", () => {
    expect(canReuseBuild(root, buildKey(root))).toBe(false);
    const key = compiled();
    put("data/learning.db", "user-progress");
    put("private-content/unit.txt", "user-content");
    expect(buildKey(root)).toBe(key);
    expect(canReuseBuild(root, key)).toBe(true);
    expect(readFileSync(join(root, "data/learning.db"), "utf8")).toBe("user-progress");
  });

  it("Next 首次请求生成的运行缓存不使重启重新构建，预生成的正文仍验证", () => {
    put(".next/server/app/manifest.webmanifest.body", "built-in");
    const key = compiled();
    put(".next/server/route-cache/APP_ROUTE/123/$/manifest.webmanifest.body", "cached");
    expect(canReuseBuild(root, key)).toBe(true);
    put(".next/server/app/manifest.webmanifest.body", "changed");
    expect(canReuseBuild(root, key)).toBe(false);
  });

  it.each(["src/app/page.tsx", "src/new.ts", "next.config.ts", "public/sw.js", "pnpm-lock.yaml"])(
    "%s 内容改变必须重建", (file) => {
      const key = compiled();
      put(file, "changed");
      expect(buildKey(root)).not.toBe(key);
      expect(canReuseBuild(root, buildKey(root))).toBe(false);
      expect(() => recordBuild(root, key)).toThrow();
    },
  );

  it("构建编号发生变化、运行文件丢失或安装目录变化，不沿用缓存", () => {
    const key = compiled();
    put(".next/BUILD_ID", "external");
    expect(canReuseBuild(root, key)).toBe(false);
    put(".next/BUILD_ID", "abc");
    put(".next/required-server-files.json", JSON.stringify({ appDir: root + "-old", files: [] }));
    expect(canReuseBuild(root, key)).toBe(false);
    compiled();
    rmSync(join(root, ".next/static/chunks/main.js"));
    expect(canReuseBuild(root, key)).toBe(false);
    compiled();
    rmSync(join(root, ".next/routes-manifest.json"));
    expect(canReuseBuild(root, key)).toBe(false);
  });

  it.each([".next/routes-manifest.json", ".next/server/app/page.js", ".next/static/chunks/main.js"])(
    "即使构建编号相同，%s 被替换后也不复用", (file) => {
      const key = compiled();
      put(file, "changed");
      expect(canReuseBuild(root, key)).toBe(false);
    },
  );

  it("端口冲突时不发送请求、不接管原服务", async () => {
    const server = createServer();
    let connections = 0;
    server.on("connection", (socket) => { connections++; socket.destroy(); });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw Error("expected TCP address");
      await expect(reservePort(address.port)).rejects.toThrow("占用");
      expect(server.listening).toBe(true);
      expect(connections).toBe(0);
    } finally {
      server.close();
    }
  });
});
