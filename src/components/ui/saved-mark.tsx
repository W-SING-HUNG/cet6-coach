/** Draw once when the write is confirmed. The adjacent label conveys the result. */
export function SavedMark({ className = "size-4", animate = true }: { className?: string; animate?: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" className={className} data-saved-mark={animate ? "draw" : "still"}>
      <circle cx="12" cy="12" r="9.5" fill="currentColor" fillOpacity=".08" pathLength="1" />
      <path d="m7.75 12.2 2.9 2.9 5.8-6.1" pathLength="1" />
    </svg>
  );
}
