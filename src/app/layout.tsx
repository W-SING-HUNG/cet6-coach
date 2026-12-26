import type { Metadata, Viewport } from "next";
import brand from "@/brand.json";
import "./globals.css";
import "./study.css";
import "./account.css";
import "./workspace.css";
import { coachLessons } from "@/content/coach";
import { TRACK_LABELS } from "@/domain/coach";
import { accountsEnabled } from "@/repositories/sqlite/accounts";
import { getViewer } from "@/lib/study-request";
import { SessionBoundary } from "@/components/study-session-field";
import { AppShell } from "@/components/nav/app-shell";

const lessons = coachLessons.map(({ id, title, track }) => ({ id, title, subject: TRACK_LABELS[track] }));

export const metadata: Metadata = {
  title: {
    default: brand.name,
    template: `%s · ${brand.name}`,
  },
  description: "用六级真题安排每日练习、错题复习与整卷复测。",
  applicationName: brand.name,
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: brand.name,
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#f6f7f3",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  const member = viewer ? { initial: viewer.email[0].toUpperCase(), owner: viewer.owner, pro: viewer.pro } : undefined;
  return (
    <html lang="zh-CN" data-study-session={viewer?.session} data-study-space={viewer?.id}>
      <body>
        <SessionBoundary enabled={accountsEnabled()} id={viewer?.session}>
          <AppShell member={member} lessons={lessons}>{children}</AppShell>
        </SessionBoundary>
      </body>
    </html>
  );
}
