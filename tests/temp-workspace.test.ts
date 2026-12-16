import { describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTempDir, withTempDir, withTempDirAsync, __testing } from "../tools/temp-workspace.mjs";


/** 只统计本文件自己造的目录，避免把别人的残留算进来。 */
const PREFIX = "vitest-temp-workspace-";
const listing = () => new Set(readdirSync(tmpdir()).filter((name) => name.startsWith(PREFIX)));

describe("一次性临时工作区 · 生命周期", () => {
  it("正常返回后目录被删除", () => {
    let created = "";
    withTempDir(PREFIX, (dir) => {
      created = dir;
      expect(existsSync(dir), "回调执行期间目录必须存在").toBe(true);
      writeFileSync(join(dir, "probe.txt"), "x", "utf8");
    });
    expect(existsSync(created), "返回后目录必须不存在").toBe(false);
  });

  it("回调抛出后目录仍被删除", () => {
    let created = "";
    expect(() =>
      withTempDir(PREFIX, (dir) => {
        created = dir;
        mkdirSync(join(dir, "nested"), { recursive: true });
        throw new Error("control assertion failed");
      }),
    ).toThrow("control assertion failed");
    expect(existsSync(created), "抛出后目录必须不存在").toBe(false);
  });

  it("异步回调 reject 后目录仍被删除", async () => {
    let created = "";
    await expect(
      withTempDirAsync(PREFIX, async (dir) => {
        created = dir;
        await Promise.resolve();
        throw new Error("async control failed");
      }),
    ).rejects.toThrow("async control failed");
    expect(existsSync(created), "异步失败后目录必须不存在").toBe(false);
  });

  it("dispose 可重复调用且不抛错（幂等）", () => {
    const handle = createTempDir(PREFIX);
    handle.dispose();
    expect(existsSync(handle.path)).toBe(false);
    expect(() => handle.dispose()).not.toThrow();
  });

  it("清理只作用于自己创建的路径", () => {
    /*
     * 这是本模块的核心安全属性：它**从不**扫描临时根、**从不**按通配符删除。
     * 因此先造一个"陌生"目录 —— 用 `mkdtempSync` 直接建，完全不经过本模块的
     * 登记表，模拟"其它人/其它进程的目录" —— 跑完一整轮生命周期后它必须原封
     * 不动。测完由本测试自己收尾。
     */
    const foreign = mkdtempSync(join(tmpdir(), `${PREFIX}foreign-`));
    writeFileSync(join(foreign, "keep.txt"), "keep", "utf8");

    try {
      const before = listing();
      withTempDir(PREFIX, (dir) => {
        writeFileSync(join(dir, "a.txt"), "a", "utf8");
      });
      const after = listing();

      // 本模块的临时目录净增为 0。
      const added = [...after].filter((name) => !before.has(name));
      expect(added, "正常路径不得留下本模块的目录").toEqual([]);

      // 而那个不归本模块管的目录仍在 —— 清理不得波及其它目录。
      expect(existsSync(join(foreign, "keep.txt")), "清理不得波及其它目录").toBe(true);
    } finally {
      rmSync(foreign, { recursive: true, force: true });
    }
  });

  it("正常路径结束后登记表归零", () => {
    withTempDir(PREFIX, () => {});
    expect(__testing.outstandingCount(), "不应有未回收的登记项").toBe(0);
  });
});
