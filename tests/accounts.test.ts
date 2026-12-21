import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, openDatabase } from "@/db/client";
import { guardLocalRequest, trustedLocalOrigin } from "@/lib/loopback-guard";
import { codeDigest, newCode, opaqueId } from "@/lib/account-credentials";
import { getRepositories } from "@/repositories/sqlite";
import { openAccounts, openMemberStudy } from "@/repositories/sqlite/accounts";
import {
  canClaim, DAY, devices, limit, login, recover, register, revokeDevice, secure, session, signOut, type Viewer,
} from "@/services/identity";
import { cancelCode, grantCodes, history, overview, redeem, setAccess } from "@/services/membership";
import { fourWeeks, learningActivity } from "@/services/learning-activity";
import { DEFAULT_ONBOARDING, completeOnboarding, updateDisplayName } from "@/services/onboarding";

const now = Date.UTC(2027, 0, 28, 12);
const visitor = { device: "Browser", now };
let db: ReturnType<typeof openAccounts>;
let root: string;
const credentials = () => ({ email: opaqueId() + "@example.com", password: opaqueId() });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "summit-member-"));
  db = openAccounts(root);
});
afterEach(() => {
  db.close();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

function fixture(owner = false): Viewer {
  const id = opaqueId();
  const email = credentials().email;
  db.prepare("INSERT INTO member(id,email,credential,recovery_digest,created,owner) VALUES (?,?,?,?,?,?)")
    .run(id, email, opaqueId(), opaqueId(), now, Number(owner));
  return { id, email, owner, session: opaqueId(), pro: false, proUntil: 0 };
}

describe("account security", () => {
  it("checks each edition against its own exact loopback port and rejects the other", () => {
    vi.stubEnv("PORT", "");
    vi.stubEnv("CET6_LOCAL_ORIGIN", "");
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
    for (const mode of ["accounts", "personal"]) {
      vi.stubEnv("SUMMIT_MODE", mode);
      const port = mode === "accounts" ? "3110" : "3100";
      const other = mode === "accounts" ? "3100" : "3110";
      const host = "127.0.0.1:" + port;
      const origin = "http://" + host;
      for (const task of ["dev", "start"]) {
        const script = scripts[mode === "accounts" ? task : task + ":personal"];
        expect(script).toContain("-H 127.0.0.1 -p " + port);
        expect(script.includes("--accounts")).toBe(mode === "accounts");
      }
      expect(trustedLocalOrigin()).toBe(origin);
      expect(guardLocalRequest({ host, origin }).ok).toBe(true);
      expect(guardLocalRequest({ host, origin: "http://127.0.0.1:" + other }).ok).toBe(false);
      expect(guardLocalRequest({ host: "127.0.0.1:" + other, origin }).ok).toBe(false);
    }
  });

  it("stores no usable password, recovery key or session token and grants no automatic administrator", async () => {
    const entry = credentials();
    const first = await register(db, entry, visitor);
    const viewer = session(db, first.token, now)!;
    expect(viewer).toMatchObject({ owner: false, pro: false, email: entry.email });
    const fields = JSON.stringify([
      ...db.prepare("SELECT * FROM member").all(),
      ...db.prepare("SELECT * FROM login_session").all(),
      ...db.prepare("SELECT * FROM account_event").all(),
    ]);
    expect(fields).not.toContain(first.token);
    expect(fields).not.toContain(entry.password);
    expect(fields).not.toContain(first.recovery);
    expect(session(db, viewer.session, now)).toBeNull();
    expect(session(db, first.token, now + 6 * DAY, false)?.id).toBe(viewer.id);
    expect(session(db, first.token, now + 7 * DAY)).toBeNull();
    await expect(register(db, entry, visitor)).rejects.toMatchObject({ status: 409 });
    await expect(login(db, { ...entry, password: opaqueId() }, visitor)).rejects.toMatchObject({ status: 401 });
    await expect(login(db, credentials(), visitor)).rejects.toMatchObject({ status: 401 });
    expect(session(db, first.token, now + 30 * DAY)).toBeNull();
    signOut(db, viewer, now);
    expect(session(db, first.token, now)).toBeNull();
  });

  it("one-time recovery rotates all sessions, even if the same key is submitted twice", async () => {
    const entry = credentials();
    const first = await register(db, entry, visitor);
    const second = await login(db, entry, visitor);
    const reset = { email: entry.email, code: first.recovery, password: opaqueId() };
    const attempts = await Promise.allSettled([recover(db, reset, visitor), recover(db, reset, visitor)]);
    expect(attempts.filter(a => a.status === "fulfilled")).toHaveLength(1);
    await expect(recover(db, reset, visitor)).rejects.toThrow();
    expect(session(db, first.token, now)).toBeNull();
    expect(session(db, second.token, now)).toBeNull();
    await expect(login(db, entry, visitor)).rejects.toThrow();
    const latest = await login(db, reset, visitor);
    expect(session(db, latest.token, now)?.email).toBe(entry.email);
  });

  it("requires password and local setup code before claiming the only owner", async () => {
    const key = newCode();
    vi.stubEnv("SUMMIT_OWNER_DIGEST", codeDigest(key));
    const entry = credentials();
    const first = await register(db, entry, visitor);
    const viewer = session(db, first.token, now)!;
    expect(canClaim(db)).toBe(true);
    await expect(secure(db, viewer, { action: "claim", code: newCode(), password: entry.password }, visitor))
      .rejects.toMatchObject({ status: 403 });
    expect(session(db, first.token, now)?.owner).toBe(false);
    expect(db.prepare("SELECT recovery_digest FROM member").get()?.recovery_digest).toBe(codeDigest(first.recovery));
    const result = await secure(db, viewer, { action: "claim", code: key, password: entry.password }, visitor);
    expect(session(db, first.token, now)).toBeNull();
    const owner = session(db, result.token, now)!;
    expect(owner.owner).toBe(true);
    expect(canClaim(db)).toBe(false);
    expect(() => setAccess(db, owner, owner.id, true)).toThrow();
    await expect(secure(db, owner, { action: "claim", code: key, password: entry.password }, visitor)).rejects.toThrow();
  });

  it("revokes only owned sessions, then invalidates all on suspension", async () => {
    const entry = credentials();
    const first = await register(db, entry, visitor);
    const second = await login(db, entry, visitor);
    const a = session(db, first.token, now)!;
    const b = session(db, second.token, now)!;
    const owner = fixture(true);
    expect(devices(db, a, now)).toHaveLength(2);
    expect(() => revokeDevice(db, owner, a.session, now)).toThrow();
    revokeDevice(db, a, b.session, now);
    expect(session(db, second.token, now)).toBeNull();
    setAccess(db, owner, a.id, true, now);
    expect(session(db, first.token, now)).toBeNull();
    await expect(login(db, entry, visitor)).rejects.toThrow();
    setAccess(db, owner, a.id, false, now);
    expect(session(db, first.token, now)).toBeNull();
    expect((await login(db, entry, visitor)).token).toBeTruthy();
  });

  it("limits repeated attempts and releases the bucket after the time window", () => {
    for (let i = 0; i < 8; i++) limit(db, "signin", "a", now);
    expect(() => limit(db, "signin", "a", now)).toThrow("10 分钟");
    expect(() => limit(db, "signin", "b", now)).not.toThrow();
    expect(() => limit(db, "signin", "a", now + 600_000)).not.toThrow();
  });
});

describe("membership and reporting", () => {
  it("consumes a code once and adds time to the actual expiry, with a separate redemption history", () => {
    const admin = fixture(true), a = fixture(), b = fixture();
    const { codes } = grantCodes(db, admin, 30, 5, now);
    const stored = JSON.stringify(db.prepare("SELECT * FROM grant_code").all());
    expect(stored).not.toContain(codes[0].replaceAll("-", ""));
    expect(redeem(db, a, codes[0].toLowerCase(), now).until).toBe(now + 30 * DAY);
    expect(() => redeem(db, b, codes[0], now)).toThrow();
    expect(redeem(db, a, codes[1], now + DAY).until).toBe(now + 60 * DAY);
    expect(history(db, a)).toHaveLength(2);
    expect(history(db, b)).toHaveLength(0);
    expect(overview(db, admin, "", 1, now + DAY)).toMatchObject({ total: 3, pro: 1, available: 3 });
    expect(overview(db, admin, "", 1, now + 60 * DAY)).toMatchObject({ pro: 0, available: 0 });
    expect(() => redeem(db, b, codes[3], now + 30 * DAY)).toThrow();
    const old = overview(db, admin, "", 1, now).codes.find(c => c.state === "已兑换")!;
    expect(() => cancelCode(db, admin, old.id, now)).toThrow();
  });

  it("checks the persisted role, enforces revocation and rolls back a failed exchange", () => {
    const admin = fixture(true), a = fixture(), b = fixture();
    const fake = { ...a, owner: true };
    expect(() => overview(db, fake, "", 1)).toThrow();
    expect(() => grantCodes(db, fake, 30, 1)).toThrow();
    expect(() => grantCodes(db, admin, -1, 1)).toThrow();
    expect(() => setAccess(db, a, b.id, true)).toThrow();
    const { codes } = grantCodes(db, admin, 7, 1, now);
    setAccess(db, admin, a.id, true);
    expect(() => redeem(db, a, codes[0], now)).toThrow();
    const code = overview(db, admin, "", 1, now).codes[0];
    expect(code.state).toBe("可兑换");
    cancelCode(db, admin, code.id, now);
    expect(() => redeem(db, b, codes[0], now)).toThrow();
  });

  it("never falls back to the personal study file and keeps two open workspaces independent", () => {
    vi.stubEnv("SUMMIT_MODE", "accounts");
    expect(() => getRepositories()).toThrow();
    expect(() => getDb()).toThrow();
    expect(() => openMemberStudy(root, "../invalid")).toThrow();
    const id = opaqueId();
    const a = openMemberStudy(root, id), b = openMemberStudy(root, opaqueId());
    try {
      expect(completeOnboarding(a.repos, { ...DEFAULT_ONBOARDING, displayName: "Taylor" }).ok).toBe(true);
      expect(b.repos.learner.getProfile()).toBeNull();
      expect(completeOnboarding(b.repos, { ...DEFAULT_ONBOARDING, displayName: "Morgan" }).ok).toBe(true);
      expect(a.repos.learner.getProfile()?.displayName).toBe("Taylor");
      const profile = b.repos.learner.getProfile()!;
      expect(profile.displayName).toBe("Morgan");
      expect(learningActivity(b.repos, profile.id, "2027-01-28")).toHaveLength(28);
    } finally { a.close(); b.close(); }
    const reopened = openMemberStudy(root, id);
    try { expect(reopened.repos.learner.getProfile()?.displayName).toBe("Taylor"); }
    finally { reopened.close(); }
  });

  it("renames an existing learner without resetting the study schedule or goals", () => {
    const work = openMemberStudy(root, opaqueId());
    try {
      const { learner } = work.repos;
      expect(updateDisplayName(work.repos, "Sunny")).toBeNull();
      completeOnboarding(work.repos, { ...DEFAULT_ONBOARDING, weekdayMinutes: 155, targetScore: 605 });
      const profile = learner.getProfile()!;
      const goal = learner.getGoal(profile.id);
      expect(() => updateDisplayName(work.repos, "   ")).toThrow();
      const edited = updateDisplayName(work.repos, "  Nora  ");
      expect(edited).toMatchObject({ id: profile.id, preferences: profile.preferences, displayName: "Nora" });
      expect(learner.getGoal(profile.id)).toEqual(goal);
    } finally { work.close(); }
  });

  it("refuses copied or unmarked databases without adopting their data", () => {
    const first = opaqueId(), second = opaqueId(), other = opaqueId();
    const pathFor = (id: string) => join(root, "study", id + ".sqlite");
    const original = openMemberStudy(root, first);
    try {
      expect(completeOnboarding(original.repos, { ...DEFAULT_ONBOARDING, displayName: "Alex" }).ok).toBe(true);
    } finally { original.close(); }
    copyFileSync(pathFor(first), pathFor(second));
    openDatabase(pathFor(other)).close();
    expect(() => openMemberStudy(root, second)).toThrow("账号和学习库不匹配");
    expect(() => openMemberStudy(root, other)).toThrow("账号和学习库不匹配");
    const correct = openMemberStudy(root, first);
    try { expect(correct.repos.learner.getProfile()?.displayName).toBe("Alex"); }
    finally { correct.close(); }
  });

  it("compares complete windows only, preserving rest days and the distinction between time and scores", () => {
    const days = Array.from({ length: 28 }, (_, i) => ({
      date: "2027-01-" + String(i + 1).padStart(2, "0"), minutes: i === 14 ? 90 : i === 25 ? 70 : 0,
      sessions: Number(i === 14 || i === 25), tasksCompleted: 0,
    }));
    expect(fourWeeks(days, "2027-01-25T12:00:00", 0).diff).toBeNull();
    expect(fourWeeks(days, "2027-01-01T12:00:00", 2)).toMatchObject({ diff: -20, summary: { active: 2, minutes: 160 } });
    expect(fourWeeks(days, "2027-01-01T12:00:00", 2).advice).toContain("2 条复习笔记");
  });

  it("all learning pages and actions use request-scoped access", () => {
    for (const file of readdirSync("src/app", { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file)) continue;
      const src = readFileSync(join("src/app", file), "utf8");
      expect(src, file).not.toMatch(/from ["']@\/(?:db\/client|repositories\/sqlite)["']/);
      if (file.endsWith("actions.ts")) {
        expect(src.match(/await getWriteRepositories\(/g)?.length, file).toBe(src.match(/export async function /g)?.length);
      }
    }
  });
});
