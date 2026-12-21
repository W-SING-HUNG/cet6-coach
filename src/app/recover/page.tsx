import { redirect } from "next/navigation";
import { Access } from "@/components/account/access";
import { getViewer } from "@/lib/study-request";
import { accountsEnabled } from "@/repositories/sqlite/accounts";

export const dynamic = "force-dynamic";
export const metadata = { title: "找回密码" };

export default async function Page() {
  if (!accountsEnabled() || await getViewer()) redirect("/");
  return <Access mode="recover" />;
}
