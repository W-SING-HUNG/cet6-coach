import type { KeyboardEvent } from "react";

/** Give each calendar a single tab stop. Locked dates keep their weekday columns. */
export function moveCalendarFocus(
  event: KeyboardEvent<HTMLButtonElement>,
  select: (date: string) => void,
  layout: "grid" | "strip" = "grid",
) {
  const movement = { ArrowLeft: -1, ArrowRight: 1, Home: 1, End: -1, ArrowUp: -7, ArrowDown: 7 }[event.key];
  if (!movement || (layout === "strip" && Math.abs(movement) === 7)) return;
  const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button[data-day]");
  if (!buttons?.length) return;
  event.preventDefault();
  const index = Array.from(buttons).indexOf(event.currentTarget);
  let target = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : index + movement;
  while (buttons[target]?.disabled) target += movement;
  const next = buttons[target];
  if (next?.dataset.day) {
    next.focus();
    select(next.dataset.day);
  }
}
