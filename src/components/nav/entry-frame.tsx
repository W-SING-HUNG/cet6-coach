import Link from "@/components/ui/study-link";
import type { ReactNode } from "react";
import { CircleUserRound } from "lucide-react";
import { Brand } from "./brand";
import styles from "./entry-frame.module.css";

export function EntryFrame({ children, setup = false, member = false }: {
  children: ReactNode; setup?: boolean; member?: boolean;
}) {
  return (
    <div className={styles.layout} data-setup={setup}>
      <div className={styles.scene}>
        <div className={styles.head}>
          <div className={styles.signature}><Brand /><span lang="en">CET-6 PREP</span></div>
          {member && <Link className={styles.account} href="/account">
            <CircleUserRound aria-hidden size={17} />我的账号
          </Link>}
        </div>
        <div className={styles.caption}>
          <p>{setup ? <>先定目标，<br />再安排每一天</> : <>六级备考，<br />从一套真题开始</>}<span>。</span></p>
          {!setup && <p>纸上答题，按计划复习，用新题检验进步。</p>}
        </div>
      </div>
      <div className={styles.body}><div className={styles.inner}>{children}</div></div>
    </div>
  );
}
