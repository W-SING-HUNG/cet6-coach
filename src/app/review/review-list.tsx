"use client";

import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useValueMotion } from "@/components/ui/study-motion";

export type ReviewRow = {
  id: string;
  label: string;
  detail: string;
  action?: { href: string; name: string; text: string };
};

export function QueuePager({ page, size, total, onPage }: {
  page: number; size: number; total: number; onPage: (page: number) => void;
}) {
  if (total <= size) return null;
  return (
    <div className="mt-3 flex items-center justify-between gap-2 text-sm">
      <Button aria-label="上一页" className="size-11 px-0" variant="secondary" disabled={!page}
        onClick={() => onPage(page - 1)}><ChevronLeft size={18} aria-hidden /></Button>
      <span role="status" className="tabular text-[13px] text-content-soft">
        {page * size + 1}–{Math.min(total, (page + 1) * size)} / {total} 项
      </span>
      <Button aria-label="下一页" className="size-11 px-0" variant="secondary" disabled={(page + 1) * size >= total}
        onClick={() => onPage(page + 1)}><ChevronRight size={18} aria-hidden /></Button>
    </div>
  );
}

/** Keep long queues within a few rows, including on a phone. */
export function ReviewList({ rows, label }: { rows: ReviewRow[]; label: string }) {
  const [requested, setPage] = useState(0);
  const size = 5;
  const page = Math.min(requested, Math.max(0, Math.ceil(rows.length / size) - 1));
  const motion = useValueMotion<HTMLUListElement>(page);
  const region = useRef<HTMLDivElement>(null);
  return (
    <div ref={region} className="scroll-mt-20">
      <ul ref={motion} aria-label={label} className="divide-y divide-edge border-y border-edge">
        {rows.slice(page * size, (page + 1) * size).map(({ id, label, detail, action }) => (
          <li key={id} className="flex flex-wrap items-center justify-between gap-x-3 py-3 text-sm">
            <div className="min-w-0 flex-[1_1_11rem] [overflow-wrap:anywhere]">
              <p className="leading-relaxed text-content">{label}</p>
              <p className="mt-1 text-[13px] leading-relaxed text-content-soft">{detail}</p>
            </div>
            {action && <Link href={action.href} aria-label={action.name} prefetch={false}
              className="inline-flex min-h-11 shrink-0 items-center gap-1 font-medium text-accent hover:underline">
              {action.text}<ArrowRight size={15} aria-hidden />
            </Link>}
          </li>
        ))}
      </ul>
      <QueuePager total={rows.length} size={size} page={page} onPage={value => {
        setPage(value);
        region.current?.scrollIntoView?.({ block: "nearest" });
      }} />
    </div>
  );
}
