"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { EntryFrame } from "@/components/nav/entry-frame";
import { ActionError, Password, RecoveryKey, SecretField, Submit, useAccountAction } from "./forms";

const screens = {
  login: { title: "欢迎回来", intro: "登录这台电脑上的账号，继续学习。", cta: "登录" },
  register: { title: "创建账号", intro: "用邮箱创建本机账号，开始安排每日练习。", cta: "免费注册" },
  recover: { title: "找回密码", intro: "输入注册邮箱和保存的恢复密钥，设置新密码。", cta: "重置密码" },
};

export function Access({ mode }: { mode: keyof typeof screens }) {
  const { submit, pending, error } = useAccountAction();
  const [recovery, setRecovery] = useState("");
  const { title, intro, cta } = screens[mode];
  return (
    <EntryFrame>
      {recovery ? <RecoveryKey value={recovery} next="/" fresh={mode === "register"} /> :
      <form method="post" className="member-form" onSubmit={async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const values = new FormData(form);
        const result = await submit({
          action: mode, email: String(values.get("email")), password: String(values.get("password")),
          ...(mode === "recover" && { code: String(values.get("code")) }),
        });
        if (!result) return;
        form.reset();
        if (result.recovery) setRecovery(result.recovery);
        else window.location.replace("/");
      }}>
        <div className="member-intro">
          <h1>{title}</h1>
          <p>{intro}</p>
        </div>
        <div className="member-input">
          <label htmlFor="email">邮箱</label>
          <input type="email" autoComplete="username" id="email" name="email" maxLength={254}
            autoCapitalize="none" required placeholder="name@example.com" spellCheck={false} />
        </div>
        {mode === "recover" && <SecretField label="恢复密钥" placeholder="粘贴你保存的密钥" />}
        <Password label={mode === "recover" ? "新密码" : "密码"} fresh={mode !== "login"}
          aside={mode === "login" && <Link prefetch={false} className="member-link" href="/recover">忘记密码？</Link>} />
        <ActionError error={error} />
        <Submit pending={pending}>{cta}<ArrowRight size={18} aria-hidden /></Submit>
        <div className="member-switch">
          {mode === "login" ? <>还没有账号？<Link prefetch={false} className="member-link" href="/register">免费注册</Link></>
            : mode === "register" ? <>已有账号？<Link prefetch={false} className="member-link" href="/login">登录</Link></>
            : <Link prefetch={false} className="member-link" href="/login"><ArrowLeft size={15} />返回登录</Link>}
        </div>
        {mode !== "login" && <p className="member-note">{mode === "register" ?
          "进度保存在这台电脑上。注册后请保存恢复密钥，忘记密码时需要用它找回账号。" :
          "没有密钥？如果还在其他浏览器登录，可前往「我的账号」用当前密码生成新密钥。"}</p>}
      </form>}
    </EntryFrame>
  );
}
