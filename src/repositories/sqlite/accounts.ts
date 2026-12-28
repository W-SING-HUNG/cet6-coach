import { DatabaseSync } from "node:sqlite";
import { mkdirSync, lstatSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { openDatabase } from "@/db/client";
import { createSqliteRepositories } from "./index";

export function accountsEnabled() {
  return process.env.SUMMIT_MODE === "accounts";
}

export function accountRoot() {
  // The account store belongs to the running installation and is never a build input.
  return resolve(/* turbopackIgnore: true */ process.env.SUMMIT_ACCOUNTS_DIR || join(process.cwd(), "data", "accounts"));
}

const schema = `
CREATE TABLE IF NOT EXISTS member (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  credential TEXT NOT NULL,
  recovery_digest TEXT NOT NULL,
  owner INTEGER NOT NULL DEFAULT 0 CHECK (owner IN (0,1)),
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0,1) AND (owner = 0 OR disabled = 0)),
  pro_until INTEGER NOT NULL DEFAULT 0 CHECK (pro_until >= 0),
  created INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS one_owner ON member(owner) WHERE owner = 1;
CREATE TABLE IF NOT EXISTS login_session (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  digest TEXT UNIQUE NOT NULL,
  device TEXT NOT NULL,
  created INTEGER NOT NULL,
  seen INTEGER NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS login_by_member ON login_session(member_id, seen DESC);
CREATE TABLE IF NOT EXISTS grant_code (
  id TEXT PRIMARY KEY,
  digest TEXT UNIQUE NOT NULL,
  suffix TEXT NOT NULL,
  days INTEGER NOT NULL CHECK(days IN (7,30,90,365)),
  issued_by TEXT NOT NULL REFERENCES member(id),
  issued INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  revoked INTEGER,
  redeemed INTEGER,
  redeemed_by TEXT REFERENCES member(id),
  CHECK ((redeemed IS NULL) = (redeemed_by IS NULL)),
  CHECK (redeemed IS NULL OR revoked IS NULL)
) STRICT;
CREATE INDEX IF NOT EXISTS recent_grants ON grant_code(issued DESC);
CREATE TABLE IF NOT EXISTS account_event (
  id INTEGER PRIMARY KEY,
  actor TEXT NOT NULL REFERENCES member(id),
  kind TEXT NOT NULL,
  subject TEXT,
  created INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS member_events ON account_event(actor, created DESC);
CREATE TABLE IF NOT EXISTS attempt (
  bucket TEXT PRIMARY KEY,
  uses INTEGER NOT NULL,
  retry_at INTEGER NOT NULL
) STRICT;
PRAGMA user_version = 1;
`;

/** Accounts and sessions share a directory, never a connection with a learner's data. */
export function openAccounts(root: string) {
  if (root !== ":memory:") mkdirSync(root, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(root === ":memory:" ? root : join(root, "accounts.sqlite"));
  try {
    db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    if (version === 0) db.exec("BEGIN IMMEDIATE;" + schema + "COMMIT;");
    else if (version !== 1) throw Error("账号数据需要更新版本的程序。");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

let registry: { root: string; db: DatabaseSync } | undefined;
export function accountDb() {
  if (!accountsEnabled()) throw Error("当前使用个人版。");
  const root = accountRoot();
  if (!registry) registry = { root, db: openAccounts(root) };
  if (registry.root !== root) throw Error("更改账号目录后请重启。");
  return registry.db;
}

/**
 * One short-lived connection per request. Only the verified session selects
 * the database. No changes to process.env or to the personal singleton.
 */
export function openMemberStudy(root: string, id: string) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw Error("账号标识无效。");
  const dir = join(root, "study");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, id + ".sqlite");
  if (lstatSync(dir).isSymbolicLink() || (existsSync(file) && !lstatSync(file).isFile())) {
    throw Error("请检查学习库目录。");
  }
  const db = openDatabase(file, id);
  try {
    return { repos: createSqliteRepositories(db), close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}
