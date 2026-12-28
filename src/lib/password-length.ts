/** Registration, recovery and password changes use the same limits. Spaces at the
 * ends do not count toward the minimum, but the password itself is preserved. */
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

export function missingPasswordLength(value: string) {
  return Math.max(0, MIN_PASSWORD_LENGTH - value.trim().length);
}
