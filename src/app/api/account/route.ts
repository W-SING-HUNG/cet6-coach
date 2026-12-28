import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, missingPasswordLength } from "@/lib/password-length";
import { AccountError } from "@/lib/account-credentials";
import { guardLocalRequest, trustedLocalOrigin } from "@/lib/loopback-guard";
import { sessionCookie } from "@/lib/study-request";
import { accountDb, accountsEnabled } from "@/repositories/sqlite/accounts";
import {
  login, recover, register, revokeDevice, secure, session, SESSION_LIFETIME, signOut,
} from "@/services/identity";
import { cancelCode, grantCodes, overview, redeem, setAccess } from "@/services/membership";

export const dynamic = "force-dynamic";
const email = z.string().trim().max(254).email().toLowerCase();
const password = z.string().min(1).max(MAX_PASSWORD_LENGTH);
const replacement = password.min(MIN_PASSWORD_LENGTH).refine(value => missingPasswordLength(value) === 0);
const code = z.string().trim().min(1).max(96);
const id = z.string().regex(/^[0-9a-f]{32}$/);
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("register"), email, password: replacement }),
  z.object({ action: z.literal("login"), email, password }),
  z.object({ action: z.literal("recover"), email, password: replacement, code }),
  z.object({ action: z.literal("logout") }),
  z.object({ action: z.literal("password"), password, replacement }),
  z.object({ action: z.literal("rotate"), password }),
  z.object({ action: z.literal("claim"), password, code }),
  z.object({ action: z.literal("revoke"), id }),
  z.object({ action: z.literal("redeem"), code }),
  z.object({ action: z.literal("issue"), days: z.number().int(), count: z.number().int() }),
  z.object({ action: z.literal("cancel"), id }),
  z.object({ action: z.literal("lookup"), search: z.string().max(254), page: z.number().int().positive() }),
  z.object({ action: z.literal("access"), id, disabled: z.boolean() }),
]);

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

function signedIn(result: { token: string; recovery?: string }) {
  const reference = result.token ? session(accountDb(), result.token)?.session : null;
  const response = reply({ ok: true, recovery: result.recovery, session: reference });
  response.cookies.set(sessionCookie(), result.token, {
    path: "/", httpOnly: true, sameSite: "strict", secure: trustedLocalOrigin().startsWith("https:"),
    maxAge: result.token ? SESSION_LIFETIME / 1000 : 0,
  });
  return response;
}

function deviceName(agent: string) {
  const browser = /Edg\//.test(agent) ? "Edge" : /Firefox|FxiOS/.test(agent) ? "Firefox"
    : /Chrome|CriOS/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "浏览器";
  const system = /iPhone|iPad/.test(agent) ? "iOS" : /Android/.test(agent) ? "Android" :
    /Windows/.test(agent) ? "Windows" : /Macintosh/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : "";
  return [browser, system].filter(Boolean).join(" · ");
}

async function readCommand(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new AccountError("请重新打开页面。", 415);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new AccountError("请填写表单。");
  const bytes = new Uint8Array(4096);
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.byteLength + size > bytes.length) {
      await reader.cancel();
      throw new AccountError("输入内容过长。", 413);
    }
    bytes.set(value, size);
    size += value.byteLength;
  }
  let payload: unknown;
  try { payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size))); }
  catch { throw new AccountError("请检查输入。"); }
  const parsed = command.safeParse(payload);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    throw new AccountError(field === "email" ? "请填写有效邮箱。" :
      field === "password" || field === "replacement" ? "新密码需有 " + MIN_PASSWORD_LENGTH + " 至 " + MAX_PASSWORD_LENGTH + " 个字符，首尾空格不计入最短长度。" : "请核对输入内容。");
  }
  return parsed.data;
}

export function GET(request: NextRequest) {
  if (!accountsEnabled()) return reply({}, 404);
  // Passive checks must not keep an otherwise unused session alive.
  const viewer = session(accountDb(), request.cookies.get(sessionCookie())?.value, Date.now(), false);
  return reply({ session: viewer?.session ?? null });
}

export async function POST(request: NextRequest) {
  if (!accountsEnabled()) return reply({}, 404);
  const guard = guardLocalRequest({
    host: request.headers.get("host") ?? undefined, origin: request.headers.get("origin") ?? undefined,
  });
  if (!guard.ok) return reply({ error: "请从当前应用提交。" }, 403);
  try {
    const input = await readCommand(request);
    const db = accountDb();
    const viewer = session(db, request.cookies.get(sessionCookie())?.value);
    const visitor = { device: deviceName(request.headers.get("user-agent") ?? "") };
    if (input.action === "register" || input.action === "login" || input.action === "recover") {
      if (viewer) throw new AccountError("已有登录中的账号。请刷新后再操作。", 409);
      if (input.action === "register") return signedIn(await register(db, input, visitor));
      if (input.action === "recover") return signedIn(await recover(db, input, visitor));
      return signedIn(await login(db, input, visitor));
    }
    if (!viewer || request.headers.get("x-study-session") !== viewer.session) {
      throw new AccountError("登录状态已改变，请刷新页面。", 401);
    }
    switch (input.action) {
      case "logout":
        signOut(db, viewer);
        return signedIn({ token: "" });
      case "password":
      case "claim":
      case "rotate":
        return signedIn(await secure(db, viewer, input, visitor));
      case "revoke":
        revokeDevice(db, viewer, input.id);
        break;
      case "redeem":
        return reply({ ok: true, ...redeem(db, viewer, input.code) });
      case "issue":
        return reply({ ok: true, ...grantCodes(db, viewer, input.days, input.count) });
      case "lookup": {
        const { members, current, pages, search } = overview(db, viewer, input.search, input.page);
        return reply({ ok: true, result: { members, current, pages, search } });
      }
      case "access":
        setAccess(db, viewer, input.id, input.disabled);
        break;
      case "cancel":
        cancelCode(db, viewer, input.id);
        break;
    }
    return reply({ ok: true });
  } catch (error) {
    if (error instanceof AccountError) return reply({ error: error.message }, error.status);
    return reply({ error: "账号服务暂时不可用，请稍后重试。" }, 503);
  }
}
