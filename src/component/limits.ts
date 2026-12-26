/** Keep public reads bounded even when an app forwards a user-supplied limit. */
export function listLimit(limit: number | undefined, fallback: number): number {
  if (limit === undefined) return fallback;
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new Error("limit must be a non-negative integer");
  }
  return Math.min(limit, 500);
}
