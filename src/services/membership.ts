import { transaction, type DbHandle } from "@/db/client";
import { AccountError, codeDigest, newCode, opaqueId } from "@/lib/account-credentials";
import { DAY, event, limit, type Viewer } from "./identity";

export function requireOwner(db: DbHandle, viewer: Viewer) {
  const owner = db.prepare("SELECT 1 FROM member WHERE id=? AND owner=1 AND disabled=0").get(viewer.id);
  if (!owner || !viewer.owner) throw new AccountError("需要管理员权限。", 403);
}

export function grantCodes(db: DbHandle, owner: Viewer, days: number, count: number, now = Date.now()) {
  requireOwner(db, owner);
  if (![7, 30, 90, 365].includes(days) || ![1, 5, 10].includes(count)) throw new AccountError("请核对时长和数量。");
  limit(db, "grant", owner.id, now, 30);
  const codes = Array.from({ length: count }, newCode);
  const expires = now + 30 * DAY;
  return transaction(db, () => {
    const insert = db.prepare("INSERT INTO grant_code(id,digest,suffix,days,issued_by,issued,expires) VALUES(?,?,?,?,?,?,?)");
    for (const code of codes) {
      const suffix = code.slice(-4);
      insert.run(opaqueId(), codeDigest(code), suffix, days, owner.id, now, expires);
      event(db, owner.id, "issue", now, suffix);
    }
    return { codes, expires };
  });
}

export function cancelCode(db: DbHandle, owner: Viewer, id: string, now = Date.now()) {
  requireOwner(db, owner);
  transaction(db, () => {
    const row = db.prepare("UPDATE grant_code SET revoked=? WHERE id=? AND revoked IS NULL AND redeemed IS NULL AND expires>? RETURNING suffix")
      .get(now, id, now);
    if (!row) throw new AccountError("兑换码已使用或已失效。", 409);
    event(db, owner.id, "cancel", now, String(row.suffix));
  });
}

export function redeem(db: DbHandle, viewer: Viewer, value: string, now = Date.now()) {
  limit(db, "redeem", viewer.id, now, 12);
  return transaction(db, () => {
    const row = db.prepare(
      "UPDATE grant_code SET redeemed=?,redeemed_by=? WHERE digest=? AND expires>? AND revoked IS NULL AND redeemed IS NULL RETURNING days,suffix"
    ).get(now, viewer.id, codeDigest(value), now);
    if (!row) throw new AccountError("兑换码无效、已使用或已过期。请检查后再试。", 409);
    const result = db.prepare("UPDATE member SET pro_until=MAX(pro_until,?)+? WHERE id=? AND disabled=0 RETURNING pro_until")
      .get(now, Number(row.days) * DAY, viewer.id);
    if (!result) throw new AccountError("账号已停用。", 403);
    event(db, viewer.id, "redeem", now, String(row.suffix));
    return { days: Number(row.days), until: Number(result.pro_until) };
  });
}

export function history(db: DbHandle, viewer: Viewer) {
  return db.prepare("SELECT suffix, days, redeemed FROM grant_code WHERE redeemed_by=? ORDER BY redeemed DESC LIMIT 10")
    .all(viewer.id).map(row => ({ suffix: String(row.suffix), days: Number(row.days), at: Number(row.redeemed) }));
}

export function setAccess(db: DbHandle, owner: Viewer, id: string, disabled: boolean, now = Date.now()) {
  requireOwner(db, owner);
  transaction(db, () => {
    const changed = db.prepare("UPDATE member SET disabled=? WHERE id=? AND owner=0 AND disabled<>?")
      .run(Number(disabled), id, Number(disabled));
    if (!changed.changes) throw new AccountError("此账号无法执行该操作，请刷新核对。", 409);
    if (disabled) db.prepare("DELETE FROM login_session WHERE member_id=?").run(id);
    event(db, owner.id, disabled ? "disable" : "enable", now, id);
  });
}

export function overview(db: DbHandle, owner: Viewer, search: string, page: number, now = Date.now(), requestedCodes = 1) {
  requireOwner(db, owner);
  const term = search.trim().toLowerCase().slice(0, 254);
  const size = 10;
  const metrics = db.prepare(
    "SELECT COUNT(*) AS members, COUNT(*) FILTER(WHERE disabled=0 AND pro_until>?) AS paying, " +
    "COUNT(*) FILTER(WHERE disabled=1) AS paused, COUNT(*) FILTER(WHERE instr(email,?)>0) AS results FROM member"
  ).get(now, term)!;
  const pages = Math.max(1, Math.ceil(Number(metrics.results) / size));
  const current = Math.min(pages, Math.max(1, Number.isSafeInteger(page) ? page : 1));
  const members = db.prepare("SELECT id,email,created,pro_until,disabled,owner FROM member WHERE instr(email,?)>0 ORDER BY created DESC, id LIMIT ? OFFSET ?")
    .all(term, size, (current - 1) * size).map(row => ({
      id: String(row.id), email: String(row.email), created: Number(row.created), proUntil: Number(row.pro_until),
      disabled: !!row.disabled, owner: !!row.owner,
    }));
  const codeCount = Number(db.prepare("SELECT COUNT(*) AS total FROM grant_code").get()!.total);
  const codePages = Math.max(1, Math.ceil(codeCount / size));
  const codePage = Math.min(codePages, Math.max(1, Number.isSafeInteger(requestedCodes) ? requestedCodes : 1));
  const codes = db.prepare(
    "SELECT g.id,g.suffix,g.days,g.expires,g.redeemed,g.revoked,m.email FROM grant_code g LEFT JOIN member m ON g.redeemed_by=m.id " +
    "ORDER BY g.issued DESC, g.rowid DESC LIMIT ? OFFSET ?"
  ).all(size, (codePage - 1) * size).map(row => ({
    id: String(row.id), suffix: String(row.suffix), days: Number(row.days), expires: Number(row.expires),
    state: row.redeemed ? "已兑换" : row.revoked ? "已作废" : Number(row.expires) <= now ? "已过期" : "可兑换",
    email: row.email ? String(row.email) : "",
  }));
  const activity = db.prepare(
    "SELECT e.created,e.kind,COALESCE(m.email,e.subject) AS target FROM account_event e LEFT JOIN member m ON e.subject=m.id " +
    "WHERE e.actor=? AND e.kind IN ('claim','disable','enable','issue','cancel') ORDER BY e.id DESC LIMIT 20"
  ).all(owner.id).map(row => ({ at: Number(row.created), kind: String(row.kind), target: String(row.target ?? "") }));
  const available = db.prepare("SELECT COUNT(*) AS total FROM grant_code WHERE redeemed IS NULL AND revoked IS NULL AND expires>?").get(now)!;
  return {
    current, pages, members, codes, codePages, codePage, activity, search: term,
    total: Number(metrics.members), pro: Number(metrics.paying), disabled: Number(metrics.paused), available: Number(available.total),
  };
}
