import Link from "next/link";
import type { ComponentProps } from "react";

// Study pages depend on the current plan and account. Load them only on navigation
// so editing a plan doesn't fetch stale tasks, settings or reports in the background.
export default function StudyLink(props: Omit<ComponentProps<typeof Link>, "prefetch">) {
  return <Link {...props} prefetch={false} />;
}
