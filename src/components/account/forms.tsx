"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Check, Copy, Eye, EyeOff, KeyRound, LoaderCircle } from "lucide-react";
import { notifySessionChanged } from "@/components/study-session-field";
import { studySession } from "@/lib/study-session";

export type Directory = Pick<ReturnType<typeof import("@/services/membership").overview>, "members" | "current" | "pages" | "search">;
type Result = { result?: Directory; recovery?: string; codes?: string[]; expires?: number; days?: number; until?: number };
type Payload = Record<string, string | number | boolean>;

export function useAccountAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);

  async function submit(payload: Payload): Promise<Result | null> {
    if (busy.current) return null;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/account", {
        method: "POST",
        headers: { "content-type": "application/json", "x-study-session": studySession() ?? "" },
        credentials: "same-origin", cache: "no-store",
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!result.ok) {
        setError(result.error || "未能保存，请稍后重试。");
        return null;
      }
      if (["register", "login", "recover", "logout", "password", "claim", "rotate"].includes(String(payload.action))) {
        notifySessionChanged(result.session ?? null);
      }
      return result;
    } catch {
      setError("连接中断，暂时无法确认结果。请刷新后核对。");
      return null;
    } finally {
      setPending(false);
      busy.current = false;
    }
  }
  return { submit, pending, error, setError };
}

export function Password({ label, name = "password", fresh = false, aside }: {
  label: string; name?: string; fresh?: boolean; aside?: ReactNode;
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="member-input">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id}>{label}</label>{aside}
      </div>
      <div className="member-password">
        <input id={id} name={name} required type={shown ? "text" : "password"}
          autoComplete={fresh ? "new-password" : "current-password"} minLength={fresh ? 12 : 1} maxLength={128}
          placeholder={fresh ? "至少 12 个字符" : "输入密码"} />
        <button type="button" aria-label={(shown ? "隐藏" : "显示") + label}
          aria-pressed={shown} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  );
}

export function SecretField({ label, placeholder }: { label: string; placeholder: string }) {
  const id = useId();
  return <div className="member-input">
    <label htmlFor={id}>{label}</label>
    <input id={id} name="code" autoComplete="off" maxLength={96} required spellCheck={false} placeholder={placeholder} />
  </div>;
}

export function ActionError({ error }: { error: string }) {
  return error ? <p role="alert" className="member-error">{error}</p> : null;
}

export function Submit({ pending, children }: { pending: boolean; children: ReactNode }) {
  return <button className="member-btn" type="submit" disabled={pending}>
    {pending ? <LoaderCircle className="animate-spin" size={18} aria-label="正在提交" /> : children}
  </button>;
}

export function CopySecret({ value, text = "复制" }: { value: string; text?: string }) {
  const [copied, setCopied] = useState("");
  return (
    <button type="button" className="member-copy" onClick={async () => {
      try { await navigator.clipboard.writeText(value); setCopied("已复制"); }
      catch { setCopied("请选中文字复制"); }
    }}>
      {copied === "已复制" ? <Check size={16} /> : <Copy size={16} />}
      <span aria-live="polite">{copied || text}</span>
    </button>
  );
}

export function RecoveryKey({ value, next, fresh }: { value: string; next: string; fresh?: boolean }) {
  return (
    <div className="member-recovery member-form">
      <span className="member-icon"><KeyRound size={23} aria-hidden /></span>
      <div>
        <h1 tabIndex={-1} ref={el => { el?.focus(); }}>保存恢复密钥</h1>
        <p>{fresh ? "账号已创建。" : "旧密钥和其他设备上的登录已失效。"}忘记密码时，用邮箱和这串密钥找回账号。</p>
      </div>
      <div className="member-secret">
        <code>{value}</code><CopySecret value={value} text="复制密钥" />
      </div>
      <p>仅显示这一次。请存入密码管理器，妥善保管。登录后可在「我的账号」重新生成。</p>
      <button className="member-btn" onClick={() => window.location.replace(next)}>
        我已保存，继续 <ArrowRight size={18} />
      </button>
    </div>
  );
}
