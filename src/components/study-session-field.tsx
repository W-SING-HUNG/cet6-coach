"use client";

import { createContext, useContext, useEffect } from "react";
import { clearAnswerDrafts } from "@/lib/answer-draft";
import { studySession } from "@/lib/study-session";

const ActiveSession = createContext<string | undefined>(undefined);
const channel = "summit-six:identity";
// Rotation can leave a recovery key on screen until the user confirms saving it.
// Keep the expected session separate from the page ID used to authorize writes.
let replacement: string | null | undefined;

export function notifySessionChanged(session: string | null) {
  clearAnswerDrafts();
  replacement = session;
  try {
    const signal = new BroadcastChannel(channel);
    signal.postMessage("refresh");
    signal.close();
  } catch {
    // Older browsers revalidate on focus.
  }
}

export function StudySessionField() {
  const id = useContext(ActiveSession);
  return id ? <input type="hidden" name="studySession" value={id} /> : null;
}

export function SessionBoundary({ children, id, enabled }: {
  children: React.ReactNode; id?: string; enabled: boolean;
}) {
  useEffect(() => {
    if (!enabled) return;
    if (!id) clearAnswerDrafts();
    let active = true;
    let pending = 0;
    const current = () => replacement === undefined ? studySession() ?? null : replacement;
    const check = async () => {
      if (!active) return;
      const expected = current();
      const call = ++pending;
      try {
        const response = await fetch("/api/account", { cache: "no-store" });
        if (!response.ok) return;
        const result = await response.json();
        if (active && call === pending && expected === current() && result.session !== expected) {
          clearAnswerDrafts();
          active = false;
          document.body.hidden = true;
          window.location.replace("/");
        }
      } catch {
        // A temporary loss of connectivity must not discard an answer.
      }
    };
    const hide = (event: PageTransitionEvent) => {
      if (event.persisted) document.body.hidden = true;
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    let signal: BroadcastChannel | undefined;
    try {
      signal = new BroadcastChannel(channel);
      signal.onmessage = check;
    } catch { /* The focus check still runs. */ }
    const poll = window.setInterval(() => {
      if (!document.hidden && current()) void check();
    }, 60_000);
    window.addEventListener("focus", check);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      active = false;
      signal?.close();
      window.clearInterval(poll);
      window.removeEventListener("focus", check);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, [enabled, id]);
  return <ActiveSession.Provider value={id}>{children}</ActiveSession.Provider>;
}
