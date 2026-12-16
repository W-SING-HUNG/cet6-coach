import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/db/client";
import { SCHEMA_PRAGMAS, SCHEMA_SQL, SCHEMA_VERSION } from "@/db/schema";
import { backupBeforeLaunch } from "../scripts/launch.mjs";
import { chooseSnapshot } from "../scripts/restore-study.mjs";
import {
  defaultStudyPath, inspectSnapshots, restoreStudySnapshot, saveStudySnapshot,
} from "../scripts/study-backup.mjs";

let root: string;
let original: string;
let folder: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "学习者's local "));
  mkdirSync(join(root, "data"));
  original = join(root, "data", "cet6.db");
  folder = join(root, "data", "learning-backups");
});
afterEach(() => rmSync(root, { force: true, recursive: true }));

const profile = `INSERT INTO learner_profile(id,display_name,weekday_minutes,weekend_minutes,created_at,updated_at)
  VALUES ('sample','Synthetic learner',60,120,'now','now')`;
const session = `INSERT INTO study_session(id,profile_id,kind,skill,started_at,finished_at,duration_minutes)
  VALUES ('example','sample','practice','reading','now','now',15)`;

function createFixture(version = SCHEMA_VERSION, empty = false) {
  const db = new DatabaseSync(original);
  try {
    db.exec(SCHEMA_PRAGMAS);
    db.exec(version === 15 ? SCHEMA_SQL.replace(/^ +review_failed +INTEGER.+$/m, "") : SCHEMA_SQL);
    db.prepare("INSERT INTO schema_meta VALUES ('schema_version',?)").run(String(version));
    if (!empty) db.exec(profile);
  } finally { db.close(); }
}

function readName() {
  const db = new DatabaseSync(original, { readOnly: true });
  try { return db.prepare("SELECT display_name FROM learner_profile").get()?.display_name; }
  finally { db.close(); }
}

function renameLearner() {
  const db = new DatabaseSync(original);
  try { db.exec("UPDATE learner_profile SET display_name = 'New name'"); }
  finally { db.close(); }
}

describe("默认学习库本机备份", () => {
  it("首次启动或尚未设置学习者时不创建空快照", () => {
    expect(backupBeforeLaunch(root, {})).toBe("pending");
    expect(existsSync(original)).toBe(false);
    createFixture(SCHEMA_VERSION, true);
    expect(backupBeforeLaunch(root, {})).toBe("pending");
    expect(existsSync(folder)).toBe(false);
  });

  it("遵守环境优先级，自定义库不读取默认学习记录", () => {
    writeFileSync(original, "never open");
    writeFileSync(join(root, ".env"), "CET6_DB_PATH=data/cet6.db");
    writeFileSync(join(root, ".env.production.local"), "CET6_DB_PATH='another path.db'");
    expect(backupBeforeLaunch(root, {})).toBe("custom");
    expect(defaultStudyPath(root, { CET6_DB_PATH: "./data/cet6.db" })).toBe(true);
    expect(defaultStudyPath(root, { CET6_DB_PATH: ":memory:" })).toBe(false);
    expect(readdirSync(join(root, "data"))).toEqual(["cet6.db"]);
  });

  it("实时记录已提交 WAL 中的训练，避免展示个人信息", async () => {
    createFixture();
    const db = new DatabaseSync(original);
    try {
      db.exec(session);
      expect(backupBeforeLaunch(root, {})).toMatch(/^\d{13}$/);
      const [item] = inspectSnapshots(root);
      expect(item.metadata).toEqual({ version: SCHEMA_VERSION, hasProfile: true, sessions: 1 });
      if (process.platform !== "win32") {
        expect(statSync(join(folder, item.name)).mode & 0o777).toBe(0o600);
        expect(statSync(folder).mode & 0o777).toBe(0o700);
      }
      const log: string[] = [];
      await chooseSnapshot(root, async () => "", (line: string) => { log.push(line); });
      expect(log.join("")).toContain("1 次训练记录");
      expect(log.join("")).not.toContain(root);
      expect(log.join("")).not.toContain("Synthetic learner");
    } finally { db.close(); }
  });

  it("保留三个备份日各自最近一份，跳过无关或损坏的文件", () => {
    createFixture();
    const day = (n: number, h = 12) => new Date(2026, 1, n, h).getTime();
    const corrupt = saveStudySnapshot(root, day(1))!;
    writeFileSync(join(folder, corrupt), "fake");
    writeFileSync(join(folder, "notes.txt"), "keep");
    for (const n of [2, 3, 4, 8]) saveStudySnapshot(root, day(n));
    saveStudySnapshot(root, day(8, 14));
    expect(inspectSnapshots(root).filter((item) => item.metadata).map((item) => item.time))
      .toEqual([day(8, 14), day(4), day(3)]);
    expect(readFileSync(join(folder, "notes.txt"), "utf8")).toBe("keep");
    expect(readFileSync(join(folder, corrupt), "utf8")).toBe("fake");
  });

  it("旧库在迁移之前保存，升级后能还原并再次正常迁移", () => {
    createFixture(15);
    backupBeforeLaunch(root, {});
    const [before] = inspectSnapshots(root);
    expect(before.kind).toBe("upgrade");
    expect(before.metadata?.version).toBe(15);
    openDatabase(original).close();
    renameLearner();
    saveStudySnapshot(root);
    expect(inspectSnapshots(root).map((item) => item.kind).sort()).toEqual(["auto", "upgrade"]);
    const result = restoreStudySnapshot(root, before.name, "RESTORE");
    expect(result.restored.version).toBe(15);
    const db = openDatabase(original);
    try {
      expect(db.prepare("SELECT value FROM schema_meta WHERE key='schema_version'").get()?.value)
        .toBe(String(SCHEMA_VERSION));
      expect(db.prepare("SELECT review_failed FROM study_cycle_mock").all()).toEqual([]);
    } finally { db.close(); }
    expect(readName()).toBe("Synthetic learner");
  });

  it("两步确认后才替换，恢复前副本也可选，始终保留一个回退点", async () => {
    createFixture();
    const name = saveStudySnapshot(root);
    renameLearner();
    const choose = async (...answers: string[]) =>
      chooseSnapshot(root, async () => answers.shift() ?? "", () => {});
    await choose("1", "restore");
    await choose("99", "RESTORE");
    expect(() => restoreStudySnapshot(root, name, "OK")).toThrow(/确认/);
    expect(() => restoreStudySnapshot(root, "../" + name, "RESTORE")).toThrow(/找不到/);
    expect(inspectSnapshots(root)).toHaveLength(1);
    expect(readName()).toBe("New name");
    await choose("1", "RESTORE");
    expect(readName()).toBe("Synthetic learner");
    const undo = inspectSnapshots(root).find((item) => item.kind === "undo")!;
    restoreStudySnapshot(root, undo.name, "RESTORE");
    expect(readName()).toBe("New name");
    expect(inspectSnapshots(root).filter((item) => item.kind === "undo")).toHaveLength(1);
  });

  it("缺失原库但存在备份时禁止悄悄新建，可在明确确认后恢复", () => {
    createFixture();
    const name = saveStudySnapshot(root);
    openDatabase(original).close();
    rmSync(original);
    expect(() => backupBeforeLaunch(root, {})).toThrow(/Restore-Summit/);
    expect(restoreStudySnapshot(root, name, "RESTORE").undo).toBeNull();
    expect(readName()).toBe("Synthetic learner");
  });

  it("备份内容被替换即使是健康的 SQLite 也会拒绝，保留原库", () => {
    createFixture();
    const name = saveStudySnapshot(root)!;
    renameLearner();
    writeFileSync(join(folder, name), readFileSync(original));
    expect(inspectSnapshots(root)[0].metadata).toBeNull();
    expect(() => restoreStudySnapshot(root, name, "RESTORE")).toThrow(/不完整/);
    expect(readName()).toBe("New name");
    expect(readdirSync(folder)).toEqual([name]);
  });

  it("当前库有连接或无法备份时不能覆盖原库", () => {
    createFixture();
    const name = saveStudySnapshot(root);
    renameLearner();
    const db = new DatabaseSync(original);
    try {
      db.exec("BEGIN IMMEDIATE");
      expect(() => restoreStudySnapshot(root, name, "RESTORE")).toThrow();
      db.exec("ROLLBACK");
    } finally { db.close(); }
    expect(readName()).toBe("New name");
    writeFileSync(original, "unreadable");
    expect(() => restoreStudySnapshot(root, name, "RESTORE")).toThrow();
    expect(readFileSync(original, "utf8")).toBe("unreadable");
    expect(readdirSync(folder)).toEqual([name]);
  });

  it("对未来版本、硬链接或异常目录不执行备份", () => {
    createFixture(SCHEMA_VERSION + 1);
    expect(() => backupBeforeLaunch(root, {})).toThrow(/版本不兼容/);
    linkSync(original, join(root, "linked"));
    expect(() => saveStudySnapshot(root)).toThrow(/链接/);
    writeFileSync(folder, "unrelated");
    expect(() => saveStudySnapshot(root)).toThrow(/目录异常/);
    expect(readFileSync(folder, "utf8")).toBe("unrelated");
  });

  it.skipIf(process.platform === "win32")("拒绝经目录链接将备份写向其他位置", () => {
    createFixture();
    const target = join(root, "elsewhere");
    mkdirSync(target);
    symlinkSync(target, folder);
    expect(() => saveStudySnapshot(root)).toThrow(/目录异常/);
    expect(readdirSync(target)).toEqual([]);
  });
});
