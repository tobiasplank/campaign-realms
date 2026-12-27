/**
 * Tells an answer of the sign-in service ("this code is wrong") from no
 * answer at all (unreachable, overloaded, an answer nobody can read, or too
 * many requests just now). Routes
 * that change a sign-in stop on the second kind and ask to try again later.
 */
export function isOutage(error: unknown): boolean {
  if (!error) return false;
  const status = typeof error === 'object' && 'status' in error ? error.status : undefined;
  return typeof status !== 'number' || status < 400 || status === 429 || status >= 500;
}
