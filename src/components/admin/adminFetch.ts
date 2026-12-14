/**
 * POST helper for the admin console islands (audit fix WP-02). Reads the
 * answer strictly: a localized message from the server is shown, anything
 * else falls back to the caller's text.
 */

export type AdminPostResult = { ok: true } | { ok: false; message: string | null };

/** Localized message of an error answer: `message`, or `error` when the admin guard answered (`code`) */
export function adminErrorMessage(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const record = body as Record<string, unknown>;
  if (typeof record.message === 'string' && record.message) return record.message;
  if (typeof record.code === 'string' && typeof record.error === 'string' && record.error) return record.error;
  return null;
}

export async function postAdmin(url: string, payload: Record<string, unknown>): Promise<AdminPostResult> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body: unknown = await response.json().catch(() => null);
  const failed = !response.ok || (typeof body === 'object' && body !== null && 'error' in body);
  return failed ? { ok: false, message: adminErrorMessage(body) } : { ok: true };
}
