import Link from "@/components/ui/study-link";
import { ArrowRight, Check } from "lucide-react";
import { requireViewer } from "@/lib/study-request";
import { Redeem } from "@/components/account/redeem";
import { dateTime } from "@/components/account/display";
import { accountDb } from "@/repositories/sqlite/accounts";
import { history } from "@/services/membership";

export const dynamic = "force-dynamic";
export const metadata = { title: "会员方案" };

function Benefits({ items }: { items: string[] }) {
  return <ul className="grid gap-3 text-[15px]">
    {items.map(item => <li className="flex items-start gap-2" key={item}>
      <Check className="mt-1 shrink-0 text-accent" size={16} aria-hidden />{item}
    </li>)}
  </ul>;
}

export default async function MembershipPage() {
  const viewer = await requireViewer();
  const records = history(accountDb(), viewer);
  return <>
    <div className="member-heading">
      <h1>会员方案</h1>
      <p>{viewer.pro ? "Pro 有效至 " + dateTime(viewer.proUntil) + "（北京时间）。" : "免费版包含完整备考流程。想看长期趋势，可用兑换码开通 Pro。"}到期后保留学习记录，不自动续费。</p>
    </div>
    <div className="member-pair member-plans">
      <section className="member-panel">
        <h2>Free {!viewer.pro && <span className="member-badge">当前方案</span>}</h2>
        <p>每天知道先练什么</p>
        <Benefits items={["能力诊断与每日计划", "六级短课、专项训练与计时", "错题复做与间隔复习", "整卷登记和学习进度"]} />
        <Link href="/" className="member-btn secondary">继续学习<ArrowRight size={16} /></Link>
      </section>
      <section className="member-panel member-plan-pro">
        <h2>Pro {viewer.pro && <span className="member-badge">当前方案</span>}</h2>
        <p>看清近四周的学习节奏</p>
        <Benefits items={["包含 Free 的全部功能", "近 28 天训练趋势与周间对比", "按实际记录生成的复盘建议", "导出训练明细，打印或保存 PDF"]} />
        <Redeem pro={viewer.pro} />
      </section>
    </div>
    {records.length > 0 &&
      <section className="member-panel">
        <h2>最近兑换记录</h2>
        <ul className="member-rows">
          {records.map(({ suffix, days, at }) => <li key={at + suffix} className="member-row">
            <span>Pro · {days} 天 <span className="member-small">尾号 {suffix}</span></span>
            <span className="member-small ml-auto">{dateTime(at)}</span>
          </li>)}
        </ul>
      </section>}
  </>;
}
