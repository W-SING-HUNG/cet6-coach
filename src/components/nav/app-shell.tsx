"use client";

import { ActiveClock } from "@/components/study-timer";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen, ChartNoAxesCombined, CalendarDays, House, Layers3, LoaderCircle, Settings,
} from "lucide-react";
import { cn } from "@/lib/utils";
import brand from "@/brand.json";
import { Brand } from "./brand";

export type ShellKind = "wide" | "focused" | "immersive";

const PLAN = { href: "/plan", zh: "计划", icon: CalendarDays };
const NAV = [
  { href: "/today", zh: "今日", icon: House },
  PLAN,
  { href: "/practice", zh: "练习", icon: BookOpen },
  { href: "/review", zh: "复习", icon: Layers3 },
  { href: "/progress", zh: "进度", icon: ChartNoAxesCombined },
  { href: "/settings", zh: "设置", icon: Settings },
];

// 阅读工作区自行管理分栏与工具栏。入口、诊断只展示当前流程。
export function shellKindOf(pathname: string): ShellKind {
  if (/^\/practice\/papers\/[^/]+\/train\/[^/]+/.test(pathname)) return "immersive";
  if (pathname === "/settings" || pathname === "/onboarding" || pathname.startsWith("/diagnostic")) {
    return "focused";
  }
  return "wide";
}

function NavIcon({ item }: { item: typeof PLAN }) {
  const { pending } = useLinkStatus();
  if (pending) return <LoaderCircle aria-hidden className="animate-spin" />;
  return <item.icon aria-hidden />;
}

function NavLink({ item, pathname }: { item: typeof PLAN; pathname: string }) {
  const active = pathname === item.href || pathname.startsWith(item.href + "/");
  return (
    <Link className="coach-tab" href={item.href} aria-current={active ? "page" : undefined}>
      <NavIcon item={item} />
      {item.zh}
    </Link>
  );
}

export function AppShell({ children, member }: {
  children: React.ReactNode;
  member?: { initial: string; owner: boolean; pro: boolean };
}) {
  const pathname = usePathname();
  if (["/login", "/register", "/recover"].includes(pathname)) {
    return <main id="main">{children}</main>;
  }
  if (member && ["/account", "/membership", "/admin", "/insights"].includes(pathname)) {
    const tabs = [["/account", "我的账号"], ["/membership", "会员方案"], ["/insights", "深度分析"]];
    if (member.owner) tabs.push(["/admin", "管理"]);
    return (
      <div className="member-space">
        <header className="member-top">
          <div className="member-bound">
            <Link href="/" aria-label="Summit Six 首页"><Brand /></Link>
            <Link href="/" className="member-back">返回学习 <BookOpen aria-hidden size={16} /></Link>
          </div>
          <nav className="member-bound" aria-label="账号导航">
            {tabs.map(([href, text]) => <Link href={href} key={href} aria-current={pathname === href ? "page" : undefined}>{text}</Link>)}
          </nav>
        </header>
        <main id="main" className="member-bound member-body">{children}</main>
      </div>
    );
  }
  const shell = shellKindOf(pathname);
  const diagnostic = pathname.startsWith("/diagnostic");
  const setup = pathname === "/onboarding";
  const training = (/^\/practice\/[^/]+$/.test(pathname) && !["/practice/coach", "/practice/courses", "/practice/papers"].includes(pathname))
    || pathname.startsWith("/review/reading/") || pathname.startsWith("/practice/coach/");
  const showNav = shell !== "immersive" && !diagnostic && !setup && !training;
  return (
    <div data-shell={shell} className={cn("flex min-h-dvh flex-col bg-surface", setup && "setup-shell")}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-sm focus:bg-content focus:px-3 focus:py-2 focus:text-sm focus:text-surface-raised"
      >
        跳到主要内容
      </a>
      {showNav && (
        <header className="coach-bar">
          <div className={cn("coach-row", member && "with-member")}>
            <Link className="inline-flex" href="/today" aria-label={`${brand.name} 首页`}><Brand /></Link>
            <nav className="hidden grow items-center sm:flex" aria-label="学习导航">
              {NAV.map(item => <NavLink key={item.href} item={item} pathname={pathname} />)}
            </nav>
            <div className="sm:hidden"><NavLink item={PLAN} pathname={pathname} /></div>
            {member && <Link href="/account" aria-label="我的账号" className="member-avatar-link">
              <span data-pro={member.pro}>{member.initial}</span>
            </Link>}
          </div>
        </header>
      )}
      {showNav && <ActiveClock />}
      {member && (setup || diagnostic) && <Link className="member-setup-link" href="/account">我的账号</Link>}
      {diagnostic && <div className={cn("flex justify-center pt-5 sm:pt-7", member && "member-diagnostic-brand")}><Brand /></div>}
      <main id="main" className={cn("app-canvas flex-1", shell === "immersive" && "min-h-0")}>
        {children}
      </main>
      {showNav && (
        <nav aria-label="主导航" className="coach-dock fixed inset-x-0 bottom-0 z-30 flex sm:hidden">
          {NAV.filter(item => item !== PLAN).map(item => <NavLink key={item.href} item={item} pathname={pathname} />)}
        </nav>
      )}
    </div>
  );
}
