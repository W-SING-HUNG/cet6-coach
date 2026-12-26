"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { playMotion } from "@/components/ui/study-motion";

/** Server refreshes can return the same plan twice. Only signal rows that actually changed. */
export function AgendaRows({ children }: { children: ReactNode }) {
  const list = useRef<HTMLOListElement>(null);
  const lastOrder = useRef<string[]>([]);
  const running = useRef<Array<() => void>>([]);

  useLayoutEffect(() => {
    if (!list.current) return;
    const rows = Array.from(list.current.querySelectorAll<HTMLLIElement>(":scope > li[data-task]"));
    const before = lastOrder.current;
    const order = rows.map(row => row.dataset.task!);
    lastOrder.current = order;
    if (!before.length || (before.length === order.length && before.every((id, i) => id === order[i]))) return;

    running.current.forEach(stop => stop());
    running.current = [];
    const positions = new Map(before.map((id, i) => [id, i]));
    rows.forEach((row, index) => {
      const old = positions.get(order[index]);
      if (old === index) return;
      const direction = old !== undefined && old < index ? -1 : 1;
      const stop = playMotion(row, {
        transform: [`translateY(${direction * 8}px)`, "none"],
        opacity: [old === undefined ? .55 : .85, 1],
      }, .25, Math.min(index, 4) * .024);
      if (stop) running.current.push(stop);
    });
  }, [children]);
  useLayoutEffect(() => () => running.current.forEach(stop => stop()), []);

  return <ol ref={list} className="divide-y divide-edge">{children}</ol>;
}
