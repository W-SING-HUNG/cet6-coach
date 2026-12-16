#!/usr/bin/env node
/** 仅供本机交互恢复。备份列表不显示人名、答案或机器路径。 */
import { existsSync, realpathSync } from "node:fs";
import { dirname } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { PORT, reservePort } from "./launch.mjs";
import { backupErrorMessage, defaultStudyPath, inspectSnapshots, restoreStudySnapshot } from "./study-backup.mjs";

const ENTRY = fileURLToPath(import.meta.url);
const labels = { auto: "自动保存", upgrade: "升级之前", undo: "恢复之前" };

export async function chooseSnapshot(root, ask, report = console.log) {
  const all = inspectSnapshots(root);
  const valid = all.filter((item) => item.metadata);
  if (valid.length < all.length) report("已跳过未通过校验的备份。");
  if (!valid.length) {
    report("没有可用的本机备份。请检查 data/learning-backups 目录。");
    return;
  }
  const describe = (item) =>
    `${new Date(item.time).toLocaleString("zh-CN", { hour12: false })}  ${labels[item.kind]}  ${item.metadata.sessions} 次训练记录`;
  valid.forEach((item, index) => report(`${index + 1}. ${describe(item)}`));
  const choice = (await ask("输入备份编号，回车取消 › ")).trim();
  const selected = /^[1-9]\d*$/.test(choice) && valid[Number(choice) - 1];
  if (!selected) return report("已取消，原记录保持不变。");
  report("将恢复到 " + describe(selected));
  report("此操作会覆盖现有学习记录。替换前会保存当前记录，成功后仅保留最新一份恢复前副本。");
  const confirmation = (await ask("输入大写 RESTORE 并回车确认，其他输入取消 › ")).trim();
  if (confirmation !== "RESTORE") return report("已取消，原记录保持不变。");
  const { undo } = restoreStudySnapshot(root, selected.name, confirmation);
  report("已恢复并通过完整性检查。请重新启动 Summit Six。");
  if (undo) report("需要撤回时，关闭程序后重新运行恢复工具，选择「恢复之前」。");
}

async function main() {
  const root = dirname(dirname(ENTRY));
  if (!defaultStudyPath(root)) throw Error("当前使用自定义数据库，恢复工具仅用于默认学习库。");
  const guard = await reservePort(PORT);
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log("请先关闭所有 Summit Six 启动窗口。");
    await chooseSnapshot(root, (text) => input.question(text));
  } finally {
    input.close();
    guard.close();
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === ENTRY) {
  main().catch((error) => {
    const reason = !error.code && /^(端口 |当前使用自定义数据库)/.test(error.message)
      ? error.message : backupErrorMessage(error);
    console.error("恢复未完成。" + reason);
    process.exitCode = 1;
  });
}
