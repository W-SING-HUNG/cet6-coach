"use client";

import * as Accordion from "@radix-ui/react-accordion";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./course-accordion.module.css";

export function CourseAccordion({ children }: { children: ReactNode }) {
  return (
    <Accordion.Root type="single" collapsible className={styles.list}>
      {children}
    </Accordion.Root>
  );
}

export function CourseSection({ value, title, count, watched, children }: {
  value: string;
  title: ReactNode;
  count: number;
  watched: number;
  children: ReactNode;
}) {
  return (
    <Accordion.Item value={value} className={styles.item}>
      <Accordion.Header>
        <Accordion.Trigger className={styles.trigger}>
          {title}
          <span className={styles.progress}>
            已看 {watched} / {count}
            <span aria-hidden className={styles.track}>
              <span style={{ width: (count ? watched / count * 100 : 0) + "%" }} />
            </span>
          </span>
          <ChevronDown aria-hidden className={styles.arrow} />
        </Accordion.Trigger>
      </Accordion.Header>
      <Accordion.Content className={styles.content}>
        <div className="px-3 pb-2 sm:px-4">{children}</div>
      </Accordion.Content>
    </Accordion.Item>
  );
}
