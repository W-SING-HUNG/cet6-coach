"use client";

import { useRouter } from "next/navigation";
import Link from "@/components/ui/study-link";
import { useState } from "react";
import { ArrowRight, CheckCircle, Ticket, X } from "lucide-react";
import { StudyDialog, StudyDialogTitle } from "@/components/ui/study-dialog";
import { ActionError, SecretField, Submit, useAccountAction } from "./forms";
import { dateTime } from "./display";

export function Redeem({ pro }: { pro: boolean }) {
  const [open, setOpen] = useState(false);
  const [granted, setGranted] = useState<{ until: number; days: number }>();
  const { submit, pending, error, setError } = useAccountAction();
  const router = useRouter();
  const close = () => { setOpen(false); setError(""); setGranted(undefined); };
  return <StudyDialog open={open} onOpenChange={value => value ? setOpen(true) : close()} busy={pending}
    trigger={<button className="member-btn"><Ticket size={18} aria-hidden />{pro ? "用兑换码续期" : "兑换 Pro"}</button>}>
    <div className="member-modal">
      <div className="member-modal-title">
        <StudyDialogTitle>{granted ? "兑换成功" : "兑换 Summit Six Pro"}</StudyDialogTitle>
        <button type="button" className="member-round" aria-label="关闭" disabled={pending} onClick={close}><X size={19} /></button>
      </div>
      {granted ? <div className="member-form">
        <p role="status" className="flex items-center gap-2 text-accent"><CheckCircle size={20} />已增加 {granted.days} 天 Pro 权益</p>
        <p>有效至 {dateTime(granted.until)}（北京时间）。</p>
        <Link className="member-btn" href="/insights">查看深度分析 <ArrowRight size={16} /></Link>
      </div> :
      <form method="post" className="member-form" onSubmit={async event => {
        event.preventDefault();
        const result = await submit({ action: "redeem", code: String(new FormData(event.currentTarget).get("code")) });
        if (result?.until && result.days) {
          setGranted({ until: result.until, days: result.days });
          router.refresh();
        }
      }}>
        <SecretField label="兑换码" placeholder="粘贴管理员发放的兑换码" />
        <p className="member-note">每个兑换码限用一次，兑换后绑定当前账号。已有的有效期会顺延。</p>
        <ActionError error={error} />
        <Submit pending={pending}>确认兑换</Submit>
      </form>}
    </div>
  </StudyDialog>;
}
