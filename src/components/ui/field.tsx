import type { ButtonHTMLAttributes, InputHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const fieldBase =
  "coach-field w-full min-w-0 rounded-sm border bg-surface-raised px-3 text-content placeholder:text-content-faint transition-colors disabled:cursor-not-allowed disabled:bg-surface-sunken disabled:opacity-70";

export function Field({
  label,
  hint,
  error,
  suffix,
  htmlFor,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  suffix?: string;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <label htmlFor={htmlFor} className="text-sm font-medium text-content">
        {label}
        {suffix ? <span className="ml-2 text-[13px] font-medium text-accent">{suffix}</span> : null}
      </label>
      {children}
      {error ? (
        <p className="text-[12px] text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[12px] text-content-faint">{hint}</p>
      ) : null}
    </div>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(fieldBase, "h-10 border-edge-strong text-sm focus:border-accent", className)}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(fieldBase, "border-edge-strong py-2.5 text-sm leading-relaxed focus:border-accent", className)}
      {...props}
    />
  );
}

export function ToggleChip({
  active,
  children,
  className,
  ...props
}: { active: boolean; children: React.ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "rounded-sm border px-3 py-1.5 text-[13px] font-medium transition-colors",
        active
          ? "border-accent bg-accent-soft text-accent"
          : "border-edge-strong bg-surface-raised text-content-soft hover:border-content-faint hover:text-content",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
