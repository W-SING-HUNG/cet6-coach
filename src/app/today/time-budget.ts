/** Only submitted minutes have been charged. A saved assignment can exceed today's remaining time. */
export function timeBudget({ availableMinutes, completedMinutes, plannedMinutes }: {
  availableMinutes: number;
  completedMinutes: number;
  plannedMinutes: number;
}) {
  const left = Math.max(0, availableMinutes - completedMinutes);
  const estimate = Math.max(0, plannedMinutes - completedMinutes);
  return {
    left, estimate,
    limited: availableMinutes > 0 && estimate > left,
    unallocated: Math.max(0, left - estimate),
  };
}
