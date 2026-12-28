import { BookMarked, BookOpen, Headphones, Languages, ListTree, PenLine, type LucideIcon } from "lucide-react";
import type { CoachTrack } from "@/domain/coach";
import { cn } from "@/lib/utils";

const icons: Record<CoachTrack, LucideIcon> = {
  reading: BookOpen,
  vocabulary: BookMarked,
  grammar: ListTree,
  listening: Headphones,
  writing: PenLine,
  translation: Languages,
};

/** Keep the subject colour when a task status replaces its usual symbol. */
export function StudyTrack({ track, icon, className }: {
  track: CoachTrack;
  icon?: LucideIcon;
  className?: string;
}) {
  const Icon = icon ?? icons[track];
  return (
    <span className={cn("track-glyph", className)} data-track={track} aria-hidden>
      <Icon className="size-5" />
    </span>
  );
}
