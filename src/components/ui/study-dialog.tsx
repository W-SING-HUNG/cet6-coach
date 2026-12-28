"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useRef, type ReactElement, type ReactNode } from "react";
import { cn } from "@/lib/client-utils";
import styles from "./study-dialog.module.css";

export const StudyDialogTitle = Dialog.Title;

interface StudyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger?: ReactElement;
  returnFocus?: () => HTMLElement | null | undefined;
  children: ReactNode;
  placement?: "sheet" | "navigator";
  dismissOutside?: boolean;
  busy?: boolean;
  className?: string;
}

/** 答题时锁住背景。没有固定触发按钮时，仍能回到原来的焦点。 */
export function StudyDialog({
  open, onOpenChange, trigger, returnFocus, children, placement = "sheet", busy = false,
  dismissOutside = true, className,
}: StudyDialogProps) {
  const content = useRef<HTMLDivElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!busy) onOpenChange(next); }}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className={styles.backdrop} />
        <Dialog.Content
          ref={content}
          aria-modal="true" aria-describedby={undefined} aria-busy={busy}
          className={cn(styles.panel, styles[placement], className)}
          onOpenAutoFocus={event => {
            origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            const target = content.current?.querySelector<HTMLElement>("[data-initial-focus]:not(:disabled)");
            if (target) {
              event.preventDefault();
              target.focus();
            }
          }}
          onCloseAutoFocus={event => {
            const target = returnFocus?.() ?? (trigger ? null : origin.current);
            if (target?.isConnected) {
              event.preventDefault();
              target.focus({ preventScroll: true });
            }
          }}
          onInteractOutside={event => { if (!dismissOutside || busy) event.preventDefault(); }}
          onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}
        >
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
