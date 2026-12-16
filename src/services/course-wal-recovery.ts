
import { DatabaseSync } from "node:sqlite";
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname } from "node:path";

/** SQLite 的 WAL 边车后缀（顺序即删除/检查顺序）。 */
const SIDECAR_SUFFIXES = ["-wal", "-shm"] as const;

export interface ExclusiveProbeResult {
  /** 是否成功取得排它锁（= 没有其它连接）。 */
  exclusive: boolean;
  error: string | null;
}

export function probeExclusiveAccess(dbPath: string): ExclusiveProbeResult {
  if (!existsSync(/* turbopackIgnore: true */ dbPath)) {
    return { exclusive: false, error: "目标数据库不存在。" };
  }
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(dbPath);
    /*
     * `busy_timeout = 0`：**立刻**失败，而不是等 5 秒。
     *
     * 这里的问题是"有没有人正在用"，不是"能不能等到它用完"。等待会把
     * "有人在用"变成"稍后可能能用"，那是一个不确定的判据，不适合作为
     * 破坏性操作的前置条件。
     */
    db.exec("PRAGMA busy_timeout = 0");
    db.exec("PRAGMA locking_mode = EXCLUSIVE");
    db.exec("BEGIN EXCLUSIVE");
    db.exec("COMMIT");
    return { exclusive: true, error: null };
  } catch (error) {
    const message = (error as Error).message;
    const locked = /locked|busy/i.test(message);
    return {
      exclusive: false,
      error: locked
        ? "database is locked —— 还有其它连接正在读或写这个数据库。"
        : `无法取得排它访问：${message}`,
    };
  } finally {
    try {
      db?.close();
    } catch {
      /* 忽略：close 失败不改判据 */
    }
  }
}

export interface SidecarState {
  wal: { present: boolean; bytes: number };
  shm: { present: boolean; bytes: number };
}

function inspectSidecars(dbPath: string): SidecarState {
  const read = (suffix: string): { present: boolean; bytes: number } => {
    const path = `${dbPath}${suffix}`;
    if (!existsSync(/* turbopackIgnore: true */ path)) return { present: false, bytes: 0 };
    try {
      return { present: true, bytes: statSync(/* turbopackIgnore: true */ path).size };
    } catch {
      return { present: true, bytes: 0 };
    }
  };
  return { wal: read("-wal"), shm: read("-shm") };
}

function sidecarsCarryTransactions(state: SidecarState): boolean {
  return state.wal.present && state.wal.bytes > 0;
}

export interface SettleResult {
  ok: boolean;
  /** 打开前边车状态（用于报告"原来有 WAL，里面可能有已提交事务"）。 */
  before: SidecarState;
  /** 关闭后边车状态。 */
  after: SidecarState;
  /** 打开-关闭期间是否观察到 SQLite 读到了 WAL 内容（用 page_count 间接观察不可靠，故只记事实）。 */
  detail: string;
  error: string | null;
}

/**
 * **让 SQLite 自己把 WAL 收干净**：打开 → 立即关闭。
 *
 * 这是官方唯一认可的"移除 WAL 的安全做法"。关键在于：
 *
 * - 我们**不**碰 `-wal` 文件本身；
 * - 打开动作会让 SQLite 重放 WAL 里的已提交事务（如果之前是异常退出）；
 * - 关闭动作会让 SQLite 做最后一次 checkpoint 并清理边车。
 *
 * ── 为什么还要"断言边车已消失" ──
 *
 * 因为打开-关闭成功**不等于**边车被清掉了：若还有别的连接开着，SQLite 会保留
 * WAL。此时若继续替换主库，就等于**在一个仍在使用的库上做破坏性操作** ——
 * 那正是本模块要排除的形态。因此这一步是**前置条件**，不是事后观察。
 */
export function settleWalBeforeReplace(dbPath: string): SettleResult {
  const before = inspectSidecars(dbPath);
  if (!existsSync(/* turbopackIgnore: true */ dbPath)) {
    return {
      ok: false,
      before,
      after: before,
      detail: "目标数据库不存在，无需（也无法）settle。",
      error: "目标数据库不存在。",
    };
  }

  let db: DatabaseSync | null = null;
  let checkpointLog = 0;
  let checkpointed = 0;
  try {
    /*
     * 用**普通读写连接**打开：只有读写连接才会执行 WAL 恢复与 checkpoint。
     * `{ readOnly: true }` 在存在 `-wal` 时可能无法完成恢复（官方 §5 讲的是
     * 只读可读性，不是恢复）。恢复语义必须是读写。
     */
    db = new DatabaseSync(dbPath);
    const row = db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get() as
      | { busy?: number | bigint; log?: number | bigint; checkpointed?: number | bigint }
      | undefined;
    checkpointLog = Number(row?.log ?? 0);
    checkpointed = Number(row?.checkpointed ?? 0);
  } catch (error) {
    try {
      db?.close();
    } catch {
      /* 忽略 */
    }
    return {
      ok: false,
      before,
      after: inspectSidecars(dbPath),
      detail: "打开/checkpoint 失败。",
      error: `无法安全收拢 WAL：${(error as Error).message}`,
    };
  }

  try {
    db.close();
  } catch (error) {
    return {
      ok: false,
      before,
      after: inspectSidecars(dbPath),
      detail: "关闭失败。",
      error: `关闭数据库连接失败：${(error as Error).message}`,
    };
  }

  /*
   * ── 主判据：关闭之后必须能拿到**排它**访问 ──
   *
   * 这一步不依赖任何文件系统行为（不依赖 `rename` 会不会 EBUSY，也不依赖
   * 谁在哪个平台）。它问的是数据库自己的并发语义：现在还有没有人跟我同时用。
   *
   * 有别人在用 ⇒ 他的 WAL 里可能有已提交事务 ⇒ 替换会丢数据 ⇒ **拒绝**。
   */
  const exclusive = probeExclusiveAccess(dbPath);
  if (!exclusive.exclusive) {
    return {
      ok: false,
      before,
      after: inspectSidecars(dbPath),
      detail: `排它访问失败：${exclusive.error ?? "未知"}`,
      error:
        `无法安全收拢 WAL：${exclusive.error ?? "仍有其它连接持有该数据库"}` +
        "在这种状态下替换主库会丢失 WAL 中已提交的事务，因此**拒绝继续**。" +
        "请关闭其它占用该数据库的进程后重试。",
    };
  }

  const after = inspectSidecars(dbPath);
  if (after.wal.present && after.wal.bytes > 0) {
    return {
      ok: false,
      before,
      after,
      detail: `checkpoint log=${checkpointLog} checkpointed=${checkpointed}，剩余 -wal=${after.wal.bytes} 字节。`,
      error:
        `WAL 未能收拢（WAL 帧 ${checkpointed}/${checkpointLog}，剩余 -wal ${after.wal.bytes} 字节）。` +
        "在这种状态下替换主库会丢失已提交事务，因此**拒绝继续**。",
    };
  }

  const hadWal = before.wal.present;
  return {
    ok: true,
    before,
    after,
    detail: hadWal
      ? `已让 SQLite 收拢残留 WAL（${before.wal.bytes} 字节）；边车现已消失，已提交事务已并入主库。`
      : "没有残留边车；数据库已是自洽形态。",
    error: null,
  };
}

export interface ReplaceResult {
  ok: boolean;
  /** 被替换的旧主库备份路径（同目录，`.pre-replace-*`）。 */
  oldDbBackup: string | null;
  detail: string;
  error: string | null;
}

/**
 * 安全地把 `snapshotPath` 换到 `targetPath`。
 *
 * ── 前置条件（任一不成立即失败关闭）──
 *
 * 1. 目标库不存在残留边车（调用方应先用 `settleWalBeforeReplace`）；
 * 2. **快照自己**也不得带 `-wal`：带 WAL 的快照不是一个自洽的库
 *    （它是从崩溃现场原样拷来的），用它替换会得到"新主库 + 别人的 WAL"。
 *
 * ── 为什么先把旧主库改名保留，而不是直接覆盖 ──
 *
 * `rename` 覆盖是不可逆的单步动作。若紧接其后的校验失败，就没有"原处"可回。
 * 因此顺序是：旧库 → `.pre-replace-*`（临时名），新库 → 目标名。
 * 成功则删掉那个临时名；失败则把它改回来。
 *
 * 这样即使中途被杀，盘上**至少有一个完整的主库文件**，而且命名能让人看出
 * 它是什么（不是随机 `.tmp`）。
 */
export function replaceDatabaseFile(targetPath: string, snapshotPath: string): ReplaceResult {
  // ── 前置条件 1：目标不得携带**承载事务**的 WAL ──
  const targetSidecars = inspectSidecars(targetPath);
  if (sidecarsCarryTransactions(targetSidecars)) {
    return {
      ok: false,
      oldDbBackup: null,
      detail: "目标库仍有承载事务的 WAL 边车。",
      error:
        `目标库旁边仍有非空 WAL（-wal=${targetSidecars.wal.bytes} 字节）。` +
        "必须先让 SQLite 干净关闭（settleWalBeforeReplace），否则替换会丢失已提交事务。",
    };
  }

  // ── 前置条件 2：快照自己不得携带**承载事务**的 WAL ──
  const snapshotSidecars = inspectSidecars(snapshotPath);
  if (sidecarsCarryTransactions(snapshotSidecars)) {
    return {
      ok: false,
      oldDbBackup: null,
      detail: "快照带有承载事务的 WAL 边车，不是自洽的库。",
      error:
        `快照旁带有非空 -wal（${snapshotSidecars.wal.bytes} 字节），说明它不是一份自洽的库文件。` +
        "用它替换会产成「新主库 + 别人的 WAL」，SQLite 打开时会因此损坏或静默丢事务。" +
        "请改用 VACUUM INTO 产出的快照。",
    };
  }

  if (!existsSync(/* turbopackIgnore: true */ snapshotPath)) {
    return { ok: false, oldDbBackup: null, detail: "快照不存在。", error: "快照不存在。" };
  }

  if (existsSync(/* turbopackIgnore: true */ targetPath)) {
    const exclusive = probeExclusiveAccess(targetPath);
    if (!exclusive.exclusive) {
      return {
        ok: false,
        oldDbBackup: null,
        detail: "目标库仍被其它连接持有。",
        error:
          `目标库仍被其它连接持有：${exclusive.error ?? "未知"}` +
          "替换会丢失对方的已提交数据，因此**拒绝**。请先关闭占用它的进程。",
      };
    }
  }

  mkdirSync(dirname(targetPath), { recursive: true });

  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const stagedNew = `${targetPath}.staged-${stamp}`;
  const oldBackup = `${targetPath}.pre-replace-${stamp}`;
  const hadOld = existsSync(/* turbopackIgnore: true */ targetPath);

  // ① 先把新库复制到**同目录**暂存（同卷 ⇒ rename 才是原子的）
  try {
    copyFileSync(snapshotPath, stagedNew);
    // 暂存副本必须能独立打开（证明它是完整的库，而不是被中途截断）
    const probe = new DatabaseSync(stagedNew, { readOnly: true });
    try {
      probe.prepare("SELECT 1 AS ok").get();
    } finally {
      probe.close();
    }
  } catch (error) {
    try {
      rmSync(stagedNew, { force: true });
    } catch {
      /* 忽略 */
    }
    return {
      ok: false,
      oldDbBackup: null,
      detail: "新库暂存失败。",
      error: `无法准备新库文件：${(error as Error).message}`,
    };
  }

  // ② 旧库改名保留（不删除 —— 它是失败时的唯一回退点）
  if (hadOld) {
    try {
      renameSync(targetPath, oldBackup);
    } catch (error) {
      try {
        rmSync(stagedNew, { force: true });
      } catch {
        /* 忽略 */
      }
      return {
        ok: false,
        oldDbBackup: null,
        detail: "旧库无法让位。",
        error:
          `无法把旧库移开（${(error as Error).message}）。` +
          "这通常表示还有进程/连接持有它。**目标库未被改动**。",
      };
    }
  }

  // ③ 新库就位
  try {
    renameSync(stagedNew, targetPath);
  } catch (error) {
    // 回滚：把旧库改回原处
    try {
      if (hadOld) renameSync(oldBackup, targetPath);
    } catch {
      /* 回滚也失败 —— 下面如实报告 */
    }
    try {
      rmSync(stagedNew, { force: true });
    } catch {
      /* 忽略 */
    }
    return {
      ok: false,
      oldDbBackup: hadOld ? oldBackup : null,
      detail: "新库就位失败，已尝试回滚。",
      error: `无法把新库放到目标位置（${(error as Error).message}）。旧库已尝试恢复原处。`,
    };
  }

  // ④ 新库能打开吗？打不开就把旧的换回来（这是替换后唯一的安全网）
  try {
    const probe = new DatabaseSync(targetPath, { readOnly: true });
    try {
      probe.prepare("SELECT 1 AS ok").get();
    } finally {
      probe.close();
    }
  } catch (error) {
    try {
      rmSync(targetPath, { force: true });
      if (hadOld) renameSync(oldBackup, targetPath);
    } catch {
      /* 忽略 */
    }
    return {
      ok: false,
      oldDbBackup: hadOld ? oldBackup : null,
      detail: "新库就位后无法打开，已回滚。",
      error: `替换后的数据库无法打开（${(error as Error).message}）。已尝试回滚到旧库。`,
    };
  }

  return {
    ok: true,
    oldDbBackup: hadOld ? oldBackup : null,
    detail: hadOld
      ? "已替换数据库；旧库保留为 .pre-replace-* 以便校验失败时回退。"
      : "已写入数据库（此前不存在）。",
    error: null,
  };
}

/** 删除替换后保留的旧库副本（校验通过后调用）。 */
export function discardOldDatabaseCopy(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch {
    /* 保留也无害：它是完整的主库文件 */
  }
}

/** 供测试与诊断使用：读取边车状态。 */
export function readSidecarState(dbPath: string): SidecarState {
  return inspectSidecars(dbPath);
}

export { SIDECAR_SUFFIXES };
