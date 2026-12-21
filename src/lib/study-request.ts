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
