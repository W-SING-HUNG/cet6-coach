import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function accountDirectory(env = process.env) {
  return resolve(env.SUMMIT_ACCOUNTS_DIR || join(process.cwd(), "data", "accounts"));
}

export function ownerExists(root) {
  const path = join(root, "accounts.sqlite");
  if (!existsSync(path)) return false;
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return !!db.prepare("SELECT 1 FROM member WHERE owner=1").get();
  } finally { db.close(); }
}

/**
 * A first registrant never receives elevated privileges. The local operator
 * receives the one-time bootstrap code on an interactive console only.
 */
export function accountLaunch(port, interactive = process.stdout.isTTY) {
  const root = accountDirectory();
  const env = {
    SUMMIT_MODE: "accounts", SUMMIT_ACCOUNTS_DIR: root, SUMMIT_OWNER_DIGEST: "",
    CET6_CONTENT_ROOT: join(root, "materials"),
    CET6_LOCAL_ORIGIN: "http://127.0.0.1:" + port,
  };
  if (interactive && !ownerExists(root)) {
    const code = randomBytes(16).toString("hex").toUpperCase();
    env.SUMMIT_OWNER_DIGEST = createHash("sha256").update(code).digest("hex");
    console.log("\n仅首次设置管理员时使用，请勿分享管理码。");
    console.log("注册并保存恢复密钥后，点「我的账号 → 激活管理员」。");
    console.log("本次管理码  " + code.match(/.{4}/g).join("-") + "\n");
  }
  return env;
}
