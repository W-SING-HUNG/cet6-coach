import Link from "@/components/ui/study-link";
import { ArrowRight, ChevronRight, SlidersHorizontal } from "lucide-react";
import { Devices, EditName, SecurityAction, SignOut } from "@/components/account/security";
import { dateTime } from "@/components/account/display";
import { getRepositories, requireViewer } from "@/lib/study-request";
import { accountDb } from "@/repositories/sqlite/accounts";
import { canClaim, devices } from "@/services/identity";

export const dynamic = "force-dynamic";
export const metadata = { title: "我的账号" };

export default async function AccountPage() {
  const viewer = await requireViewer();
  const profile = (await getRepositories()).learner.getProfile();
  const sessions = devices(accountDb(), viewer).map(({ seen, ...item }) => ({ ...item, time: dateTime(seen) }));
  return (
    <>
      <section className="member-profile">
        <div className="member-person">
          <span className="member-monogram" aria-hidden>{viewer.email[0].toUpperCase()}</span>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <h1>{profile?.displayName || "我的账号"}</h1>
              {profile && <EditName name={profile.displayName} />}
            </div>
            <p>{viewer.email}</p>
            {viewer.owner && <span className="member-badge mt-1">管理员</span>}
          </div>
        </div>
        <Link className="member-subscription" href="/membership">
          <span>
            <b>Summit Six {viewer.pro ? "Pro" : "Free"}</b>
            <small>{viewer.pro ? "有效至 " + dateTime(viewer.proUntil) : "查看会员方案与兑换码"}</small>
          </span>
          <ArrowRight size={19} aria-hidden />
        </Link>
      </section>
      <div className="member-pair">
        <section className="member-panel">
          <h2>账号与安全</h2>
          <div className="member-rows">
            <Link className="member-row" href={profile ? "/settings" : "/onboarding"}>
              <SlidersHorizontal aria-hidden size={18} />学习设置<ChevronRight aria-hidden className="ml-auto" size={16} />
            </Link>
            <SecurityAction action="password" />
            <SecurityAction action="rotate" />
            {canClaim(accountDb()) && <SecurityAction action="claim" />}
            <SignOut />
          </div>
        </section>
        <section className="member-panel">
          <h2>登录设备</h2>
          <Devices items={sessions} />
          <p className="member-small mt-4">可退出其他浏览器的登录。7 天未使用或登录满 30 天后需重新登录。时间为北京时间。</p>
        </section>
      </div>
    </>
  );
}
