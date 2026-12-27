"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { StudyDialog, StudyDialogTitle } from "@/components/ui/study-dialog";

export function IncompleteDialog({ open, close, remaining, revisit, submit, children }: {
  open: boolean;
  close: () => void;
  remaining: number;
  revisit: () => void;
  submit: () => void;
  children: ReactNode;
}) {
  return (
    <StudyDialog open={open} onOpenChange={next => { if (!next) close(); }}>
      <div className="space-y-4 overflow-auto p-6">
        <StudyDialogTitle className="text-xl font-semibold">还有 {remaining} 题未作答</StudyDialogTitle>
        <p className="text-sm leading-relaxed text-content-soft">{children}</p>
        <div className="flex flex-wrap gap-2">
          <Button className="min-h-11" data-initial-focus onClick={revisit}>返回补答</Button>
          <Button className="min-h-11" variant="secondary" onClick={submit}>仍然提交</Button>
        </div>
      </div>
    </StudyDialog>
  );
}
