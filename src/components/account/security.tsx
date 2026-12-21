"use client";

import { useState, useTransition } from "react";
import { updateDisplayNameAction } from "@/app/actions";
import { sessionArgs } from "@/lib/study-session";
import { useRouter } from "next/navigation";
import { ChevronRight, KeyRound, Lock, LogOut, Monitor, Pencil, ShieldCheck, X } from "lucide-react";
import { StudyDialog, StudyDialogTitle } from "@/components/ui/study-dialog";
import { ActionError, Password, RecoveryKey, SecretField, Submit, useAccountAction } from "./forms";

const actions = {
  password: { label: "修改密码", detail: "设置新密码后，将退出其他设备，并生成新的恢复密钥。", icon: Lock, button: "保存新密码" },
  rotate: { label: "更新恢复密钥", detail: "旧密钥将失效，其他设备将退出。请保管好新的密钥。", icon: KeyRound, button: "生成新密钥" },
  claim: { label: "激活管理员", detail: "输入本机启动窗口的管理码，确认由这个账号管理用户和会员。只能激活一次，其他设备会退出。", icon: ShieldCheck, button: "确认激活" },
};

export function SecurityAction({ action }: { action: keyof typeof actions }) {
  const [open, setOpen] = useState(false);
  const [recovery, setRecovery] = useState("");
  const { submit, pending, error, setError } = useAccountAction();
  const { label, detail, icon: Icon, button } = actions[action];
  return <StudyDialog open={open} busy={pending || !!recovery} dismissOutside={false}
    onOpenChange={value => { setError(""); setOpen(value); }}
    trigger={<button className="member-row">
      <Icon size={18} aria-hidden /><span>{label}</span><ChevronRight aria-hidden className="ml-auto" size={16} />
    </button>}>
    <div className="member-modal">
      <div className={recovery ? "sr-only" : "member-modal-title"}>
        <StudyDialogTitle>{recovery ? "账号已更新" : label}</StudyDialogTitle>
        {!recovery && <button type="button" className="member-round" aria-label="关闭" disabled={pending} onClick={() => setOpen(false)}><X size={19} /></button>}
      </div>
      {recovery ? <RecoveryKey value={recovery} next={action === "claim" ? "/admin" : "/account"} /> :
        <form className="member-form" method="post" onSubmit={async event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const response = await submit({
            action, password: String(data.get("password")),
            ...(action === "password" && { replacement: String(data.get("replacement")) }),
            ...(action === "claim" && { code: String(data.get("code")) }),
          });
          if (response?.recovery) setRecovery(response.recovery);
        }}>
          <p className="member-note">{detail}</p>
          {action === "claim" && <SecretField label="管理码" placeholder="粘贴本机管理码" />}
          <Password label="当前密码" />
          {action === "password" && <Password label="新密码" name="replacement" fresh />}
          <ActionError error={error} />
          <Submit pending={pending}>{button}</Submit>
        </form>}
    </div>
  </StudyDialog>;
}

export function EditName({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, change] = useTransition();
  return <StudyDialog open={open} busy={pending} onOpenChange={value => { setOpen(value); setError(""); }}
    trigger={<button type="button" className="member-round shrink-0" aria-label="修改称呼"><Pencil aria-hidden size={16} /></button>}>
    <div className="member-modal">
      <div className="member-modal-title">
        <StudyDialogTitle>修改称呼</StudyDialogTitle>
        <button className="member-round" aria-label="关闭" disabled={pending} onClick={() => setOpen(false)}><X size={19} /></button>
      </div>
      <form className="member-form" method="post" onSubmit={event => {
        event.preventDefault();
        const value = String(new FormData(event.currentTarget).get("displayName"));
        setError("");
        change(async () => {
          try {
            const result = await updateDisplayNameAction(value, ...sessionArgs());
            if (result.ok) setOpen(false);
            else setError(result.error);
          } catch {
            setError("未能确认结果，请刷新后查看。");
          }
        });
      }}>
        <div className="member-input">
          <label htmlFor="profileName">称呼</label>
          <input id="profileName" required name="displayName" defaultValue={name} autoComplete="nickname" maxLength={40} />
        </div>
        <p className="member-note">只改学习时显示的名字，登录邮箱保持不变。</p>
        <ActionError error={error} />
        <Submit pending={pending}>保存称呼</Submit>
      </form>
    </div>
  </StudyDialog>;
}

export function SignOut() {
  const { submit, pending, error } = useAccountAction();
  return <div className="grid">
    <button className="member-row text-danger" disabled={pending} onClick={async () => {
      if (await submit({ action: "logout" })) window.location.replace("/login");
    }}>
      <LogOut size={18} aria-hidden />退出登录
    </button>
    <ActionError error={error} />
  </div>;
}

export function Devices({ items }: { items: { id: string; device: string; current: boolean; time: string }[] }) {
  const router = useRouter();
  const { submit, pending, error } = useAccountAction();
  return <>
    <ul className="member-rows">
      {items.map(item => <li className="member-row" key={item.id}>
        <Monitor size={18} aria-hidden />
        <span className="min-w-0">
          <span className="block">{item.device}</span>
          <span className="member-small">最近活跃于 {item.time}</span>
        </span>
        {item.current ? <span className="member-badge ml-auto">当前</span> :
          <button className="member-link ml-auto shrink-0" disabled={pending} onClick={async () => {
            if (await submit({ action: "revoke", id: item.id })) router.refresh();
          }}>退出设备</button>}
      </li>)}
    </ul>
    <ActionError error={error} />
  </>;
}
