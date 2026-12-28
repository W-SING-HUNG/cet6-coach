"use client";

import { ActiveClock } from "@/components/study-timer";
import { useSelectionMotion } from "@/components/ui/study-motion";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen, Headphones, ClipboardCheck, LibraryBig, ChartNoAxesCombined, CalendarDays, House, Layers3, LoaderCircle, Settings,
} from "lucide-react";
import { cn } from "@/lib/utils";
import brand from "@/brand.json";
import { Ridgeline } from "./ridgeline";
import { StudySearch, type LessonIndex } from "./study-search";
import { Brand } from "./brand";

export type ShellKind = "wide" | "focused" | "immersive";

const PLAN = { href: "/plan", zh: "计划", icon: CalendarDays };
const STUDY = [
  { href: "/today", zh: "今日", icon: House },
  PLAN,
  { href: "/practice", zh: "练习", icon: BookOpen },
  { href: "/review", zh: "复习", icon: Layers3 },
  { href: "/progress", zh: "进度", icon: ChartNoAxesCombined },
];
const SETTINGS = { href: "/settings", zh: "设置", icon: Settings };
const MOBILE = [...STUDY.filter(item => item !== PLAN), SETTINGS];

// 阅读工作区自行管理分栏与工具栏。入口、诊断只展示当前流程。
export function shellKindOf(pathname: string): ShellKind {
  if (/^\/practice\/papers\/[^/]+\/train\/[^/]+/.test(pathname)) return "immersive";
  if (pathname === "/settings" || pathname === "/onboarding" || pathname.startsWith("/diagnostic")) {
    return "focused";
  }
  return "wide";
}

const resources = [
  { href: "/practice/coach", zh: "短课库", icon: LibraryBig },
  { href: "/practice/courses", zh: "讲义与课程", icon: Headphones },
  { href: "/plan/mocks", zh: "整卷登记", icon: ClipboardCheck },
];

function NavIcon({ item }: { item: typeof PLAN }) {
  const { pending } = useLinkStatus();
  if (pending) return <LoaderCircle aria-hidden className="animate-spin" />;
  return <item.icon aria-hidden />;
}

// 导航项是按账号和学习进度生成的动态页面，点击后再加载。
function NavLink({ item, pathname, marker }: {
  item: typeof PLAN;
  pathname: string;
  marker?: React.RefObject<HTMLSpanElement | null>;
}) {
  const active = pathname === item.href || pathname.startsWith(item.href + "/");
  return (
    <Link prefetch={false} className="coach-tab" href={item.href} aria-current={pathname === item.href ? "page" : active ? "location" : undefined}>
      {marker && <span ref={active ? marker : undefined} aria-hidden className="selection-mark" />}
      <NavIcon item={item} />
      {item.zh}
    </Link>
  );
}

export function AppShell({ children, member, lessons }: {
  lessons: LessonIndex;
  children: React.ReactNode;
  member?: { initial: string; owner: boolean; pro: boolean };
}) {
  const pathname = usePathname();
  const primaryMark = useSelectionMotion();
  const dockMark = useSelectionMotion();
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
            <Link prefetch={false} href="/" aria-label="Summit Six 首页"><Brand /></Link>
            <Link prefetch={false} href="/" className="member-back">返回学习 <BookOpen aria-hidden size={16} /></Link>
          </div>
          <nav className="member-bound" aria-label="账号导航">
            {tabs.map(([href, text]) => <Link prefetch={false} href={href} key={href} aria-current={pathname === href ? "page" : undefined}>{text}</Link>)}
          </nav>
        </header>
        <main id="main" className="member-bound member-body">{children}</main>
      </div>
    );
  }
  const shell = shellKindOf(pathname);
  const diagnostic = pathname.startsWith("/diagnostic");
  const diagnosticSummary = diagnostic && pathname !== "/diagnostic";
  const setup = pathname === "/onboarding";
  const training = (/^\/practice\/[^/]+$/.test(pathname) && !["/practice/coach", "/practice/courses", "/practice/papers"].includes(pathname))
    || pathname.startsWith("/review/reading/") || pathname.startsWith("/practice/coach/");
  const showNav = shell !== "immersive" && !diagnostic && !setup && !training;
  return (
    <div data-shell={shell} className={cn("flex min-h-dvh flex-col bg-surface", setup && "setup-shell", diagnosticSummary && "result-shell", showNav && "study-space")}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-sm focus:bg-content focus:px-3 focus:py-2 focus:text-sm focus:text-surface-raised"
      >
        跳到主要内容
      </a>
      {showNav && (
        <header className="coach-bar">
          <div className={cn("coach-row", member && "with-member")}>
            <Link prefetch={false} className="inline-flex" href="/today" aria-label={`${brand.name} 首页`}><Brand /></Link>
            <StudySearch key={pathname} lessons={lessons} />
            <nav className="hidden grow items-center sm:flex" aria-label="学习导航">
              {STUDY.map(item => <NavLink key={item.href} item={item} pathname={pathname} marker={primaryMark} />)}
              <div className="study-resources">
                <p>常用工具</p>
                {resources.map(item => <Link prefetch={false} key={item.href} href={item.href}
                  className="coach-tab" aria-current={pathname === item.href ? "page" : pathname.startsWith(item.href + "/") ? "location" : undefined}>
                  <item.icon aria-hidden />{item.zh}
                </Link>)}
              </div>
              <Ridgeline />
              <NavLink item={SETTINGS} pathname={pathname} marker={primaryMark} />
            </nav>
            <div className="sm:hidden"><NavLink item={PLAN} pathname={pathname} /></div>
            {member && <Link prefetch={false} href="/account" aria-label="我的账号" className="member-avatar-link">
              <span data-pro={member.pro}>{member.initial}</span><b>我的账号</b>
            </Link>}
          </div>
        </header>
      )}
      {showNav && <ActiveClock />}
      {member && diagnosticSummary && <Link prefetch={false} className="member-setup-link" href="/account">我的账号</Link>}
      {diagnosticSummary && <div className={cn("flex justify-center pt-5 sm:pt-7", member && "member-diagnostic-brand")}><Brand /></div>}
      <main id="main" className={cn("app-canvas flex-1", shell === "immersive" && "min-h-0")}>
        {children}
      </main>
      {showNav && (
        <nav aria-label="主导航" className="coach-dock fixed inset-x-0 bottom-0 z-30 flex sm:hidden">
          {MOBILE.map(item => <NavLink key={item.href} item={item} pathname={pathname} marker={dockMark} />)}
        </nav>
      )}
    </div>
  );
}
