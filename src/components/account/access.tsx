"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Brand } from "@/components/nav/brand";
import { ActionError, Password, RecoveryKey, SecretField, Submit, useAccountAction } from "./forms";

const screens = {
  login: { title: "欢迎回来", intro: "登录 Summit Six，继续你的六级备考。", cta: "登录" },
  register: { title: "创建账号", intro: "免费开始，按自己的时间安排学习和复习。", cta: "免费注册" },
  recover: { title: "找回密码", intro: "输入注册邮箱和保存的恢复密钥，设置新密码。", cta: "重置密码" },
};

export function Access({ mode }: { mode: keyof typeof screens }) {
  const { submit, pending, error } = useAccountAction();
  const [recovery, setRecovery] = useState("");
  const { title, intro, cta } = screens[mode];
  return (
    <div className="member-auth">
      <div className="member-scene">
        <div className="member-signature"><Brand /><span>CET-6 PREP</span></div>
        <div className="member-caption">
          <h2>把六级备考，<br />放进每一天<span>。</span></h2>
          <p>先测水平，按时间安排练习，趁忘记前复习。</p>
        </div>
      </div>
      <div className="member-access">
        <div className="member-access-inner">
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
              aside={mode === "login" && <Link className="member-link" href="/recover">忘记密码？</Link>} />
            <ActionError error={error} />
            <Submit pending={pending}>{cta}<ArrowRight size={18} aria-hidden /></Submit>
            <div className="member-switch">
              {mode === "login" ? <>还没有账号？<Link className="member-link" href="/register">免费注册</Link></>
                : mode === "register" ? <>已有账号？<Link className="member-link" href="/login">登录</Link></>
                : <Link className="member-link" href="/login"><ArrowLeft size={15} />返回登录</Link>}
            </div>
            {mode !== "login" && <p className="member-note">{mode === "register" ?
              "此版本的账号和进度保存在本机。邮箱用作登录名，注册后请保存恢复密钥。" :
              "没有密钥？如果还在其他浏览器登录，可前往「我的账号」用当前密码生成新密钥。"}</p>}
          </form>}
        </div>
      </div>
    </div>
  );
}
