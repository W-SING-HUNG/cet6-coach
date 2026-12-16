import brand from "@/brand.json";
import { cn } from "@/lib/utils";

export function Brand({ className }: { className?: string }) {
  return (
    <span lang="en" className={cn("coach-brand inline-flex shrink-0 items-center", className)}>
      <span className="coach-mark" aria-hidden />
      {brand.name}
    </span>
  );
}
