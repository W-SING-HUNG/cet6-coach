import { redirect } from "next/navigation";
import Link from "@/components/ui/study-link";
import { requireViewer } from "@/lib/study-request";
import { accountDb } from "@/repositories/sqlite/accounts";
import { overview } from "@/services/membership";
import { CreateCodes, MemberDirectory, OperatorAction } from "@/components/account/operations";
import { dateTime } from "@/components/account/display";

export const dynamic = "force-dynamic";
export const metadata = { title: "管理中心" };
const actions: Record<string, string> = { claim: "激活管理员", enable: "恢复账号", disable: "暂停账号", issue: "生成兑换码", cancel: "作废兑换码" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string; page?: string }> }) {
  const viewer = await requireViewer();
  if (!viewer.owner) redirect("/account");
  const { tab, page } = await searchParams;
  const active = tab === "codes" || tab === "activity" ? tab : "members";
  const data = overview(accountDb(), viewer, "", 1, undefined, Number(page));
  const { members, current, pages, search, codePages, codePage } = data;
  const summary = [["全部账号", data.total], ["有效 Pro", data.pro], ["已暂停", data.disabled], ["可用兑换码", data.available]] as const;
  return <>
    <div className="member-admin-title">
      <div className="member-heading"><h1>管理中心</h1></div>
      <CreateCodes />
    </div>
    <dl className="member-metrics">
      {summary.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
    </dl>
    <section className="member-panel">
      <nav className="member-tabs" aria-label="管理分区">
        {[["members", "用户"], ["codes", "兑换码"], ["activity", "操作记录"]].map(([id, title]) =>
          <Link key={id} href={"/admin?tab=" + id} aria-current={active === id ? "page" : undefined}>{title}</Link>)}
      </nav>
      {active === "members" && <MemberDirectory initial={{ members, current, pages, search }} />}
      {active === "codes" && <>
        {!data.codes.length && <p className="member-empty">还没有兑换码。点「生成兑换码」设置时长和数量。</p>}
        <ul className="member-rows">
          {data.codes.map(row => <li key={row.id} className="member-row">
            <span className="min-w-0 grow">
              Pro · {row.days} 天 · 尾号 {row.suffix}
              <span className="member-small block break-all">{row.email || "兑换截止 " + dateTime(row.expires)}</span>
            </span>
            <span className="member-badge shrink-0" data-muted={row.state !== "可兑换"}>{row.state}</span>
            {row.state === "可兑换" && <OperatorAction id={row.id} name={"尾号 " + row.suffix} kind="cancel" />}
          </li>)}
        </ul>
        {codePages > 1 && <div className="member-pager">
          {codePage > 1 && <Link href={"/admin?tab=codes&page=" + (codePage - 1)}>上一页</Link>}
          <span>{codePage} / {codePages}</span>
          {codePage < codePages && <Link href={"/admin?tab=codes&page=" + (codePage + 1)}>下一页</Link>}
        </div>}
      </>}
      {active === "activity" && <ul className="member-rows">
        {data.activity.map((item, index) =>
          <li key={index} className="member-row flex-wrap justify-between">
            <span className="break-all">{actions[item.kind]} {["issue", "cancel"].includes(item.kind) && "· 尾号 "}{item.target}</span>
            <span className="member-small">{dateTime(item.at)}</span>
          </li>)}
      </ul>}
    </section>
  </>;
}
