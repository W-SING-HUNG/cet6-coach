"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { StudyDialog, StudyDialogTitle } from "@/components/ui/study-dialog";
import { type Directory, ActionError, CopySecret, Submit, useAccountAction } from "./forms";
import { dateTime } from "./display";

export function CreateCodes() {
  const [open, setOpen] = useState(false);
  const [issued, setIssued] = useState<{ codes: string[]; expires: number; days: number }>();
  const { submit, pending, error, setError } = useAccountAction();
  const router = useRouter();
  const close = () => { setOpen(false); setIssued(undefined); setError(""); };
  return <StudyDialog open={open} busy={pending || !!issued} dismissOutside={false}
    onOpenChange={value => value ? setOpen(true) : close()}
    trigger={<button className="member-btn"><Plus size={17} aria-hidden />生成兑换码</button>}>
    <div className="member-modal">
      <div className="member-modal-title">
        <StudyDialogTitle>{issued ? "兑换码已生成" : "生成 Pro 兑换码"}</StudyDialogTitle>
        {!issued && <button type="button" className="member-round" aria-label="关闭" disabled={pending} onClick={close}><X size={19} /></button>}
      </div>
      {issued ?
        <div className="member-form">
          <p className="member-note">共 {issued.codes.length} 个，每个可兑换 {issued.days} 天。请在 {dateTime(issued.expires)} 前兑换。完整代码只显示一次。</p>
          <div className="member-secret">
            {issued.codes.map(value => <code key={value}>{value}</code>)}
            <CopySecret value={issued.codes.join("\n")} text="复制全部" />
          </div>
          <button className="member-btn" onClick={() => { close(); router.refresh(); }}>已保存</button>
        </div> :
        <form method="post" className="member-form" onSubmit={async event => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const days = Number(values.get("days"));
          const result = await submit({ action: "issue", count: Number(values.get("count")), days });
          if (result?.codes && result.expires) setIssued({ codes: result.codes, expires: result.expires, days });
        }}>
          <div className="member-input">
            <label htmlFor="days">会员时长</label>
            <select name="days" id="days" defaultValue="30">
              {[7, 30, 90, 365].map(day => <option key={day} value={day}>{day} 天</option>)}
            </select>
          </div>
          <div className="member-input">
            <label htmlFor="count">生成数量</label>
            <select name="count" id="count" defaultValue="1">{[1, 5, 10].map(n => <option value={n} key={n}>{n} 个</option>)}</select>
          </div>
          <p className="member-note">每个码在生成后 30 天内可使用一次，兑换后才开始计算会员时长。</p>
          <ActionError error={error} />
          <Submit pending={pending}>生成</Submit>
        </form>}
    </div>
  </StudyDialog>;
}

export function OperatorAction({ kind, id, name, onChange }: { onChange?: () => void; kind: "cancel" | "disable" | "enable"; id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const { submit, pending, error, setError } = useAccountAction();
  const router = useRouter();
  const [label, message] = {
    cancel: ["作废", "作废后此兑换码将不能再使用。"],
    disable: ["暂停", "将退出该账号的全部设备并暂停登录，记录保留，会员有效期不变。"],
    enable: ["恢复", "该账号将可以重新登录。"],
  }[kind];
  return <StudyDialog open={open} busy={pending} onOpenChange={value => { setOpen(value); setError(""); }}
    trigger={<button className="member-link shrink-0">{label}</button>}>
    <div className="member-modal member-form">
      <StudyDialogTitle className="text-xl font-semibold">{label}{kind === "cancel" ? "兑换码" : "账号"}？</StudyDialogTitle>
      <p className="break-all">{name}</p>
      <p className="member-note">{message}</p>
      <ActionError error={error} />
      <div className="flex justify-end gap-3">
        <button className="member-btn secondary" data-initial-focus disabled={pending} onClick={() => setOpen(false)}>取消</button>
        <button className={"member-btn" + (kind !== "enable" ? " danger" : "")} disabled={pending} onClick={async () => {
          const result = await submit(kind === "cancel" ? { action: "cancel", id } : { action: "access", id, disabled: kind === "disable" });
          if (result) { setOpen(false); onChange?.(); router.refresh(); }
        }}>确认{label}</button>
      </div>
    </div>
  </StudyDialog>;
}

export function MemberDirectory({ initial }: { initial: Directory }) {
  const [directory, setDirectory] = useState(initial);
  const { submit, pending, error } = useAccountAction();
  const { members, current, pages, search } = directory;
  async function lookup(page: number, term = search) {
    const response = await submit({ action: "lookup", page, search: term });
    if (response?.result) setDirectory(response.result);
  }
  return (
    <>
      <form method="post" className="member-search" onSubmit={event => {
        event.preventDefault();
        void lookup(1, String(new FormData(event.currentTarget).get("search")));
      }}>
        <div className="member-input">
          <label className="sr-only" htmlFor="member-search">按邮箱查找用户</label>
          <input id="member-search" name="search" placeholder="按邮箱查找用户" maxLength={254} type="search" autoComplete="off" />
        </div>
        <button type="submit" className="member-btn secondary" disabled={pending}>查找</button>
      </form>
      <ActionError error={error} />
      <ul className="member-rows">
        {members.map(user => <li className="member-row" key={user.id}>
          <span className="min-w-0 grow">
            <span className="block break-all">{user.email}</span>
            <span className="member-small">{user.proUntil ? "Pro 到期 " + dateTime(user.proUntil) : "注册于 " + dateTime(user.created)}</span>
          </span>
          <span className="member-badge shrink-0" data-muted={user.disabled}>{user.owner ? "管理员" : user.disabled ? "已暂停" : "正常"}</span>
          {!user.owner && <OperatorAction id={user.id} name={user.email} kind={user.disabled ? "enable" : "disable"} onChange={() => void lookup(current)} />}
        </li>)}
      </ul>
      {!members.length && <p className="member-empty">没有匹配的用户。清空邮箱后重新查找。</p>}
      {pages > 1 && <div className="member-pager">
        <button disabled={current === 1 || pending} onClick={() => void lookup(current - 1)}>上一页</button>
        <span>{current} / {pages}</span>
        <button disabled={current >= pages || pending} onClick={() => void lookup(current + 1)}>下一页</button>
      </div>}
    </>
  );
}
