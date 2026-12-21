import { randomBytes } from "node:crypto";
import { transaction, type DbHandle } from "@/db/client";
import { AccountError, codeDigest, digest, equalDigests, newCode, opaqueId, protect, verifyCredential } from "@/lib/account-credentials";

export const DAY = 86_400_000;
export const SESSION_LIFETIME = 30 * DAY;
const IDLE = 7 * DAY;
const failure = () => new AccountError("邮箱或密码不正确，或此账号暂时无法登录。", 401);
const recoveryFailure = () => new AccountError("邮箱或恢复密钥不匹配，或密钥已使用。");
const minute = 60_000;

export type Viewer = {
  id: string;
  session: string;
  email: string;
  owner: boolean;
  proUntil: number;
  pro: boolean;
};

export function event(db: DbHandle, actor: string, kind: string, now: number, subject?: string) {
  db.prepare("INSERT INTO account_event(actor,kind,created,subject) VALUES (?,?,?,?)")
    .run(actor, kind, now, subject ?? null);
}

/** Keep the attempt even if the later write rolls back. Never store the submitted secret. */
export function limit(db: DbHandle, group: string, target: string, now: number, maximum = 8) {
  const bucket = group + ":" + digest(target);
  db.prepare("DELETE FROM attempt WHERE retry_at <= ?").run(now);
  const result = db.prepare(
    "INSERT INTO attempt(bucket,uses,retry_at) VALUES (?,1,?) " +
    "ON CONFLICT(bucket) DO UPDATE SET uses=uses+1 WHERE uses < ?"
  ).run(bucket, now + 10 * minute, maximum);
  if (!result.changes) throw new AccountError("尝试次数过多，请在 10 分钟后重试。", 429);
}

function release(db: DbHandle, group: string, target: string) {
  db.prepare("DELETE FROM attempt WHERE bucket=?").run(group + ":" + digest(target));
}

function issue(db: DbHandle, id: string, device: string, now: number) {
  const token = randomBytes(32).toString("hex");
  db.prepare("DELETE FROM login_session WHERE expires<=? OR seen<=?").run(now, now - IDLE);
  db.prepare("DELETE FROM login_session WHERE id IN (SELECT id FROM login_session WHERE member_id=? ORDER BY seen DESC LIMIT -1 OFFSET 7)").run(id);
  db.prepare("INSERT INTO login_session(id,member_id,digest,device,created,seen,expires) VALUES(?,?,?,?,?,?,?)")
    .run(opaqueId(), id, digest(token), device, now, now, now + SESSION_LIFETIME);
  return token;
}

export function session(db: DbHandle, token: string | undefined, now = Date.now(), touch = true): Viewer | null {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = db.prepare(
    "SELECT m.id, m.email, m.owner, m.pro_until, s.id AS session, s.seen " +
    "FROM member m JOIN login_session s ON m.id = s.member_id " +
    "WHERE s.digest=? AND s.expires>? AND s.seen>? AND m.disabled=0"
  ).get(digest(token), now, now - IDLE);
  if (!row) return null;
  if (touch && Number(row.seen) < now - 5 * minute) {
    db.prepare("UPDATE login_session SET seen=? WHERE id=?").run(now, row.session);
  }
  return { id: String(row.id), email: String(row.email), owner: !!row.owner, session: String(row.session), proUntil: Number(row.pro_until), pro: Number(row.pro_until) > now };
}

export function devices(db: DbHandle, viewer: Viewer, now = Date.now()) {
  return db.prepare("SELECT id, device, seen FROM login_session WHERE member_id=? AND expires>? AND seen>? ORDER BY seen DESC")
    .all(viewer.id, now, now - IDLE).map(row => ({
      id: String(row.id), device: String(row.device), seen: Number(row.seen), current: row.id === viewer.session,
    }));
}

export function signOut(db: DbHandle, viewer: Viewer, now = Date.now()) {
  transaction(db, () => {
    db.prepare("DELETE FROM login_session WHERE member_id=? AND id=?").run(viewer.id, viewer.session);
    event(db, viewer.id, "logout", now);
  });
}

export function revokeDevice(db: DbHandle, viewer: Viewer, target: string, now = Date.now()) {
  if (target === viewer.session) throw new AccountError("请使用退出登录。");
  transaction(db, () => {
    const changed = db.prepare("DELETE FROM login_session WHERE member_id=? AND id=?").run(viewer.id, target);
    if (!changed.changes) throw new AccountError("会话已失效，请刷新。", 409);
    event(db, viewer.id, "revoke", now);
  });
}

type Credentials = { email: string; password: string };
type Visitor = { device: string; now?: number };
const find = (db: DbHandle, email: string) =>
  db.prepare("SELECT id, credential, recovery_digest, disabled FROM member WHERE email=?").get(email);

export async function register(db: DbHandle, { email, password }: Credentials, { device, now = Date.now() }: Visitor) {
  limit(db, "registration", "local", now, 20);
  const credential = await protect(password);
  const recovery = newCode();
  return transaction(db, () => {
    const id = opaqueId();
    const changed = db.prepare("INSERT INTO member(id,email,credential,recovery_digest,created) VALUES(?,?,?,?,?) ON CONFLICT(email) DO NOTHING")
      .run(id, email, credential, codeDigest(recovery), now);
    if (!changed.changes) throw new AccountError("这个邮箱无法注册。已有账号可以登录或找回密码。", 409);
    event(db, id, "register", now);
    return { token: issue(db, id, device, now), recovery };
  });
}

export async function login(db: DbHandle, { email, password }: Credentials, { device, now = Date.now() }: Visitor) {
  limit(db, "signin-total", "local", now, 120);
  limit(db, "signin", email, now);
  const old = find(db, email);
  const valid = await verifyCredential(password, old?.credential as string | undefined);
  return transaction(db, () => {
    // A reset or suspension during the password check must invalidate this sign-in.
    const row = find(db, email);
    if (!valid || !row || row.disabled || row.credential !== old?.credential) throw failure();
    release(db, "signin", email);
    const id = String(row.id);
    event(db, id, "login", now);
    return { token: issue(db, id, device, now) };
  });
}

export async function recover(db: DbHandle, input: Credentials & { code: string }, { device, now = Date.now() }: Visitor) {
  limit(db, "recover-total", "local", now, 120);
  limit(db, "recover", input.email, now);
  const row = find(db, input.email);
  const proof = codeDigest(input.code);
  if (!row || row.disabled || !equalDigests(proof, String(row.recovery_digest))) throw recoveryFailure();
  const credential = await protect(input.password);
  const recovery = newCode();
  return transaction(db, () => {
    const id = String(row.id);
    const result = db.prepare("UPDATE member SET credential=?,recovery_digest=? WHERE id=? AND disabled=0 AND recovery_digest=?")
      .run(credential, codeDigest(recovery), id, proof);
    if (!result.changes) throw recoveryFailure();
    db.prepare("DELETE FROM login_session WHERE member_id=?").run(id);
    release(db, "signin", input.email);
    release(db, "recover", input.email);
    event(db, id, "recover", now);
    return { token: issue(db, id, device, now), recovery };
  });
}

export type SecurityChange =
  | { action: "claim"; password: string; code: string }
  | { action: "password"; password: string; replacement: string }
  | { action: "rotate"; password: string };

export function canClaim(db: DbHandle) {
  return /^[a-f0-9]{64}$/.test(process.env.SUMMIT_OWNER_DIGEST || "") &&
    !db.prepare("SELECT 1 FROM member WHERE owner=1").get();
}

export async function secure(db: DbHandle, viewer: Viewer, input: SecurityChange, { device, now = Date.now() }: Visitor) {
  limit(db, "security", viewer.id, now);
  const row = find(db, viewer.email);
  if (!row || !(await verifyCredential(input.password, String(row.credential)))) {
    throw new AccountError("当前密码不正确。");
  }
  if (input.action === "password" && input.replacement === input.password) throw new AccountError("请设置一个不同的新密码。");
  const replacement = input.action === "password" ? await protect(input.replacement) : String(row.credential);
  return transaction(db, () => {
    const current = db.prepare("SELECT 1 FROM login_session WHERE id=? AND member_id=? AND expires>? AND seen>?")
      .get(viewer.session, viewer.id, now, now - IDLE);
    if (!current) throw new AccountError("登录已过期，请重新登录。", 401);
    const recovery = newCode();
    const changed = db.prepare("UPDATE member SET credential=?, recovery_digest=? WHERE id=? AND disabled=0 AND credential=?")
      .run(replacement, codeDigest(recovery), viewer.id, row.credential);
    if (!changed.changes) throw new AccountError("账号状态已变化，请重新登录。", 409);
    if (input.action === "claim") {
      if (!canClaim(db) || !equalDigests(codeDigest(input.code), process.env.SUMMIT_OWNER_DIGEST ?? "")) {
        throw new AccountError("管理码无效或已被使用。", 403);
      }
      db.prepare("UPDATE member SET owner=1 WHERE id=?").run(viewer.id);
    }
    db.prepare("DELETE FROM login_session WHERE member_id=?").run(viewer.id);
    release(db, "security", viewer.id);
    event(db, viewer.id, input.action, now);
    return { token: issue(db, viewer.id, device, now), recovery };
  });
}
