/** 本机启动器专用。仅处理默认学习库，课程文件不进入这里。 */
import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync, closeSync, constants, copyFileSync, fsyncSync, lstatSync, mkdirSync,
  openSync, readFileSync, readdirSync, renameSync, rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseEnv } from "node:util";
import { SCHEMA_VERSION } from "../src/db/schema.ts";
import { createDatabaseBackup } from "../src/services/course-backup.ts";

const pattern = /^(auto|upgrade|undo)-(\d{13})-([a-f0-9]{64})\.sqlite$/;
const stat = (path) => lstatSync(path, { throwIfNoEntry: false });
const sha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

// 操作系统或 SQLite 的错误可能带有个人路径、数据或 SQL。
class StudyBackupError extends Error {}
export function backupErrorMessage(error) {
  return error instanceof StudyBackupError ? error.message :
    "请关闭其他学习窗口，检查磁盘空间和 data 目录权限。若学习库损坏，请先另存整个 data 目录，保留原记录。";
}

/** @param {string} root @param {{CET6_DB_PATH?: string}} [env] */
export function defaultStudyPath(root, env = process.env) {
  const path = join(root, "data", "cet6.db");
  if (env.CET6_DB_PATH !== undefined) return resolve(root, env.CET6_DB_PATH) === path;
  // 与 Next 的生产环境加载顺序一致。无法确定的变量替换视为自定义路径。
  for (const file of [".env.production.local", ".env.local", ".env.production", ".env"]) {
    const config = join(root, file);
    if (!stat(config)) continue;
    const configured = parseEnv(readFileSync(config, "utf8")).CET6_DB_PATH;
    if (configured !== undefined) return resolve(root, configured) === path;
  }
  return true;
}

function locations(root) {
  const data = join(root, "data");
  const folder = join(data, "learning-backups");
  for (const dir of [data, folder]) {
    const info = stat(dir);
    if (info && !info.isDirectory()) throw new StudyBackupError("学习数据或备份目录异常，请使用本机普通目录。");
  }
  return { folder, original: join(data, "cet6.db") };
}

function filePresent(path) {
  const info = stat(path);
  if (!info) return false;
  if (!info.isFile() || info.nlink !== 1) throw new StudyBackupError("学习文件有链接或格式异常，已停止操作。");
  return true;
}

function hasSidecars(path) {
  return ["-journal", "-wal", "-shm"].map((suffix) => filePresent(path + suffix)).some(Boolean);
}

function metadata(db) {
  const version = Number(db.prepare("SELECT value FROM schema_meta WHERE key = 'schema_version'").get()?.value);
  if (!Number.isInteger(version) || version < 1 || version > SCHEMA_VERSION) {
    throw new StudyBackupError("学习库版本不兼容，请使用创建此库的同版或更新版程序。");
  }
  const hasProfile = !!db.prepare("SELECT id FROM learner_profile LIMIT 1").get();
  const sessions = Number(db.prepare("SELECT COUNT(*) AS n FROM study_session").get().n);
  return { version, hasProfile, sessions };
}

function checkCopy(path, digest) {
  if (!filePresent(path) || hasSidecars(path) || sha(path) !== digest) {
    throw new StudyBackupError("备份不完整或已变化，请换一份。");
  }
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
        db.prepare("PRAGMA foreign_key_check").get()) {
      throw new StudyBackupError("学习库完整性校验失败。");
    }
    return metadata(db);
  } finally {
    db.close();
  }
}

function entries(folder) {
  if (!stat(folder)) return [];
  return readdirSync(folder).flatMap((name) => {
    const match = pattern.exec(name);
    return match ? [{ name, kind: match[1], time: Number(match[2]), digest: match[3] }] : [];
  }).sort((a, b) => b.time - a.time);
}

export function inspectSnapshots(root) {
  const { folder } = locations(root);
  return entries(folder).map((item) => {
    try {
      return { ...item, metadata: checkCopy(join(folder, item.name), item.digest) };
    } catch {
      return { ...item, metadata: null };
    }
  });
}

function flush(path) {
  const fd = openSync(path, "r+");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function day(time) {
  const date = new Date(time);
  return [date.getFullYear(), date.getMonth(), date.getDate()].join("-");
}

// 只在新文件读回成功后才轮换同类、校验通过的副本。原始材料和其他文件一律保留。
function rotate(folder, kind, now, name) {
  const seen = new Set([day(now)]);
  for (const item of entries(folder).filter((entry) => entry.kind === kind)) {
    if (item.name === name || item.time > now) continue;
    const old = join(folder, item.name);
    try { checkCopy(old, item.digest); } catch { continue; }
    if (kind === "auto" && seen.size < 3 && !seen.has(day(item.time))) {
      seen.add(day(item.time));
    } else {
      try { rmSync(old); } catch { console.warn("旧备份暂时无法清理，已保留。"); }
    }
  }
}

function snapshot(db, folder, kind, now) {
  if (!stat(folder)) mkdirSync(folder, { mode: 0o700 });
  const tmp = join(folder, randomUUID() + ".tmp");
  try {
    const result = createDatabaseBackup(db, tmp);
    if (!result.ok) throw new StudyBackupError("生成学习库快照失败，请检查磁盘空间。");
    chmodSync(tmp, 0o600);
    flush(tmp);
    checkCopy(tmp, result.sha256);
    const name = [kind, now, result.sha256].join("-") + ".sqlite";
    const path = join(folder, name);
    if (!filePresent(path)) renameSync(tmp, path);
    checkCopy(path, result.sha256);
    if (kind !== "undo") rotate(folder, kind, now, name);
    return name;
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function saveStudySnapshot(root, now = Date.now()) {
  const { folder, original } = locations(root);
  if (!filePresent(original)) {
    if (entries(folder).length || hasSidecars(original)) {
      throw new StudyBackupError("学习库缺失但发现历史文件。请先运行 Restore-Summit.cmd 恢复记录。");
    }
    return null;
  }
  hasSidecars(original);
  const db = new DatabaseSync(original, { readOnly: true });
  try {
    const { version, hasProfile } = metadata(db);
    if (!hasProfile) return null;
    return snapshot(db, folder, version < SCHEMA_VERSION ? "upgrade" : "auto", now);
  } finally {
    db.close();
  }
}

// 只能在已占用启动端口且确认关闭应用后调用。恢复目标固定，不接受外部路径。
export function restoreStudySnapshot(root, name, confirmation) {
  if (confirmation !== "RESTORE") throw new StudyBackupError("没有确认恢复，保留原记录。");
  const { folder, original } = locations(root);
  const selected = entries(folder).find((item) => item.name === name);
  if (!selected) throw new StudyBackupError("找不到此备份，请重新选择。");
  const source = join(folder, selected.name);
  const stage = join(folder, randomUUID() + ".tmp");
  checkCopy(source, selected.digest);
  let undo = null;
  const now = Date.now();
  try {
    // 先暂存选中的快照。选择上一次的恢复前副本时，也能安全生成这一次的回退点。
    copyFileSync(source, stage, constants.COPYFILE_EXCL);
    chmodSync(stage, 0o600);
    flush(stage);
    checkCopy(stage, selected.digest);
    hasSidecars(original);
    if (filePresent(original)) {
      const current = new DatabaseSync(original);
      try {
        // 取得独占权并合并未落盘的 WAL。其他连接占用时拒绝替换。
        current.exec("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE; PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT");
        metadata(current);
        undo = snapshot(current, folder, "undo", now);
      } finally {
        current.close();
      }
    }
    if (hasSidecars(original)) throw new StudyBackupError("仍有未关闭的学习库日志。请停止所有学习窗口后重试。");
    renameSync(stage, original);
    const restored = checkCopy(original, selected.digest);
    // 原子替换成功后才轮换回退点，避免失败时删除正被选中的备份。
    if (undo) rotate(folder, "undo", now, undo);
    return { undo, restored };
  } finally {
    rmSync(stage, { force: true });
  }
}
