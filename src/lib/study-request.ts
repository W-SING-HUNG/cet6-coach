import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { accountDb, accountRoot, accountsEnabled, openMemberStudy } from "@/repositories/sqlite/accounts";
import { getRepositories as personalRepositories } from "@/repositories/sqlite";
import { session } from "@/services/identity";
import { digest } from "./account-credentials";
import { trustedLocalOrigin } from "./loopback-guard";

export function sessionCookie() {
  return "summit_" + digest(accountRoot() + "|" + trustedLocalOrigin()).slice(0, 16);
}

export const getViewer = cache(async () => {
  if (!accountsEnabled()) return null;
  const token = (await cookies()).get(sessionCookie())?.value;
  return session(accountDb(), token);
});

export async function requireViewer() {
  if (!accountsEnabled()) redirect("/");
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  return viewer;
}

const study = cache((id: string) => {
  const handle = openMemberStudy(accountRoot(), id);
  after(handle.close);
  return handle.repos;
});

export async function getRepositories() {
  if (!accountsEnabled()) return personalRepositories();
  return study((await requireViewer()).id);
}

/** A stale tab must never submit account A's data under account B's new cookie. */
export async function getWriteRepositories(source: unknown) {
  if (!accountsEnabled()) {
    if (source) redirect("/");
    return personalRepositories();
  }
  const viewer = await requireViewer();
  if (source !== viewer.session) redirect("/");
  return study(viewer.id);
}

/** Bind drafts to this learner and login, even on a shared computer. Keep the key independent
 * of changes to exercise wording so the reader can reject an obsolete revision. */
export async function answerDraftSlot(profileId: string, exercise: string) {
  const viewer = await getViewer();
  return digest(JSON.stringify(["answers", viewer?.session, profileId, exercise]));
}

export async function answerDraftIdentity(profileId: string, exercise: string, questions: unknown) {
  return { slot: await answerDraftSlot(profileId, exercise), revision: digest(JSON.stringify(questions)) };
}
