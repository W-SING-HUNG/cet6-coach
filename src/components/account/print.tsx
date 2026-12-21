"use client";

export function PrintReport({ children }: { children: React.ReactNode }) {
  return <button className="member-btn" onClick={() => window.print()}>{children}</button>;
}
