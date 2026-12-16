import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";


export interface EscapeLinkCapability {
  /** 能构造出真实指向根外的链接（符号链接或 Windows junction）。 */
  available: boolean;
  /** 实际可用的形态；探测失败时为 null。 */
  kind: "symlink-file" | "junction-dir" | null;
  /** 探测过程中的真实失败原因（`EPERM` 等），便于报告；成功时为 null。 */
  unavailableReason: string | null;
}

/**
 * 探测本机能否构造"指向根外"的链接。
 *
 * 每次调用都使用独立的临时目录并在结束时清理，因此不会污染调用方的夹具。
 */
export function probeEscapeLink(): EscapeLinkCapability {
  const insideRoot = mkdtempSync(join(tmpdir(), "cet6-cap-inside-"));
  const outsideRoot = mkdtempSync(join(tmpdir(), "cet6-cap-outside-"));
  const reasons: string[] = [];

  try {
    writeFileSync(join(outsideRoot, "probe-target.txt"), "probe", "utf8");

    // 形态 1：文件符号链接（POSIX、以及授予了特权的 Windows）。
    try {
      const link = join(insideRoot, "probe-link.txt");
      symlinkSync(join(outsideRoot, "probe-target.txt"), link, "file");
      const resolved = realpathSync(link);
      if (!resolved.startsWith(realpathSync(insideRoot))) {
        return { available: true, kind: "symlink-file", unavailableReason: null };
      }
      reasons.push("symlink created but did not resolve outside the root");
    } catch (error) {
      reasons.push(`symlink-file: ${(error as NodeJS.ErrnoException).code ?? String(error)}`);
    }

    // 形态 2：Windows 目录 junction（普通用户即可创建，无需特权）。
    try {
      const link = join(insideRoot, "probe-junction");
      symlinkSync(outsideRoot, link, "junction");
      if (!realpathSync(link).startsWith(realpathSync(insideRoot))) {
        return { available: true, kind: "junction-dir", unavailableReason: null };
      }
      reasons.push("junction created but did not resolve outside the root");
    } catch (error) {
      reasons.push(`junction-dir: ${(error as NodeJS.ErrnoException).code ?? String(error)}`);
    }

    return { available: false, kind: null, unavailableReason: reasons.join("; ") };
  } finally {
    rmSync(insideRoot, { recursive: true, force: true });
    rmSync(outsideRoot, { recursive: true, force: true });
  }
}

export function createEscapeLink(
  root: string,
  outsideRoot: string,
  capability: EscapeLinkCapability,
  relativeTarget: string,
): string {
  if (capability.kind === "symlink-file") {
    const segments = relativeTarget.split("/");
    const fileName = segments[segments.length - 1];
    // 目标文件放在根外，与引用路径同名，避免"名字不同也算逃逸"的歧义
    writeFileSync(join(outsideRoot, fileName), "%PDF-1.4 outside the content root\n");
    rmSync(join(root, ...segments), { force: true });
    symlinkSync(join(outsideRoot, fileName), join(root, ...segments), "file");
    return relativeTarget;
  }
  if (capability.kind === "junction-dir") {
    const segments = relativeTarget.split("/");
    const fileName = segments[segments.length - 1];
    const parentSegments = segments.slice(0, -1);
    writeFileSync(join(outsideRoot, fileName), "%PDF-1.4 outside the content root\n");
    // 用 junction 替换父目录（junction 只能指向目录）
    const parentPath = join(root, ...parentSegments);
    rmSync(parentPath, { recursive: true, force: true });
    symlinkSync(outsideRoot, parentPath, "junction");
    return relativeTarget;
  }
  throw new Error(
    `本机无法构造指向根外的链接（${capability.unavailableReason ?? "unknown"}）。` +
      `调用方必须先检查 probeEscapeLink().available。`,
  );
}

/** 供调用方建目录的便捷包装（仅用于夹具，不做任何断言）。 */
export function ensureDir(path: string): void {
  mkdirSync(path, { recursive: true });
}
