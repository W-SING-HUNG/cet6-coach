/** Decorative fill only. Keep the track width and the accessible progress text stable. */
export function ProgressFill({ value, total, className = "bg-accent" }: {
  value: number;
  total: number;
  className?: string;
}) {
  const fraction = total > 0 ? Math.min(1, Math.max(0, value / total)) : 0;
  return (
    <span
      aria-hidden
      className={`block h-full origin-left motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out ${className}`}
      style={{ transform: `scaleX(${fraction})` }}
    />
  );
}
