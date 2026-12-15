/**
 * HTTP helpers shared by the API routes: JSON answers, bounded body readers
 * (checked before parsing, audit fix plan WP-11) and safe redirects.
 */
import { objectWith } from './validate';

/** JSON response helper for API routes. */
export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Returns `target` only if it is a same-origin path, otherwise `fallback`.
 * Blocks open redirects such as `//evil.example`, `/\evil.example` and
 * absolute URLs passed through ?redirect= or ?next=.
 */
export function safeRedirectPath(target: string | null | undefined, fallback = '/dashboard'): string {
  if (!target || !target.startsWith('/') || target.startsWith('//') || target.includes('\\')) return fallback;
  try {
    const url = new URL(target, 'http://localhost');
    return url.origin === 'http://localhost' ? `${url.pathname}${url.search}${url.hash}` : fallback;
  } catch {
    return fallback;
  }
}

export type BytesResult = { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; status: 400 | 413 };

/**
 * Reads a request body with a size limit: the declared length first, then the
 * bytes actually received, so a missing or false Content-Length doesn't help.
 */
export async function readBodyBytes(request: Request, maxBytes: number): Promise<BytesResult> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, status: 413 };
  const reader = request.body?.getReader();
  if (!reader) return { ok: false, status: 400 };
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { ok: false, status: 413 };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}

export type BodyResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413 };

/** Reads a JSON body of at most `maxBytes` and parses it as `unknown` */
export async function readJsonBody(request: Request, maxBytes: number): Promise<BodyResult> {
  const body = await readBodyBytes(request, maxBytes);
  if (!body.ok) return body;
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(body.bytes)) };
  } catch {
    return { ok: false, status: 400 };
  }
}

export type ObjectResult<K extends string> = { ok: true; value: Partial<Record<K, unknown>> } | { ok: false; status: 400 | 413 };

/**
 * Reads a JSON body that must be an object with only the listed keys
 * (`objectWith`); 413 when too large, 400 for anything else. Routes then
 * check each field on its own.
 */
export async function readJsonObject<K extends string>(request: Request, keys: readonly K[], maxBytes = SMALL_BODY_BYTES): Promise<ObjectResult<K>> {
  const body = await readJsonBody(request, maxBytes);
  if (!body.ok) return body;
  const value = objectWith(body.value, keys);
  return value ? { ok: true, value } : { ok: false, status: 400 };
}

export type FormResult = { ok: true; form: FormData } | { ok: false; status: 400 | 413 };

/** Reads a multipart or url-encoded form of at most `maxBytes` before parsing it */
export async function readFormBody(request: Request, maxBytes: number): Promise<FormResult> {
  const body = await readBodyBytes(request, maxBytes);
  if (!body.ok) return body;
  try {
    const form = await new Response(body.bytes, { headers: { 'Content-Type': request.headers.get('content-type') ?? '' } }).formData();
    return { ok: true, form };
  } catch {
    return { ok: false, status: 400 };
  }
}

/** Body limit for small JSON requests (ids, flags, short texts) */
export const SMALL_BODY_BYTES = 16 * 1024;
/** Body limit for requests that carry one sealed record (the database checks the exact tiers) */
export const SEALED_BODY_BYTES = 256 * 1024;

/** A JSON body of at most `maxBytes` as `unknown`, or null when it is too large or not JSON */
export async function readJsonOrNull(request: Request, maxBytes = SMALL_BODY_BYTES): Promise<unknown> {
  const body = await readJsonBody(request, maxBytes);
  return body.ok ? body.value : null;
}

/**
 * Reads named text fields from a JSON or form body (auth and account forms).
 * Missing fields read as ''; null when the body is too large, not parseable,
 * holds an unknown key, a non-text value or a text longer than `maxLength`.
 */
export async function readTextFields<K extends string>(
  request: Request,
  keys: readonly K[],
  maxLength = 1024,
  maxBytes = SMALL_BODY_BYTES,
): Promise<Record<K, string> | null> {
  const contentType = request.headers.get('content-type') ?? '';
  const entries: [string, unknown][] = [];
  if (contentType.includes('application/json')) {
    const body = await readJsonOrNull(request, maxBytes);
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
    entries.push(...Object.entries(body));
  } else if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
    const body = await readFormBody(request, maxBytes);
    if (!body.ok) return null;
    entries.push(...body.form.entries());
  } else {
    return null;
  }
  const fields = Object.fromEntries(keys.map((key) => [key, ''])) as Record<K, string>;
  for (const [key, value] of entries) {
    if (!(keys as readonly string[]).includes(key)) return null;
    if (value === null || value === undefined) continue;
    if (typeof value !== 'string' || value.length > maxLength) return null;
    fields[key as K] = value;
  }
  return fields;
}
