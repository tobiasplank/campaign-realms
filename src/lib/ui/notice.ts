/**
 * One-time notices after a server redirect (phase 13): `?notice=<key>` on
 * the target page turns into a toast and is removed from the address bar.
 * Only keys listed here are shown; their texts live in `auth.confirm`.
 */
import type { AlertTone } from './alert';

export const NOTICES = { emailChanged: 'success', emailChangePartial: 'info' } as const satisfies Record<string, AlertTone>;
export type Notice = keyof typeof NOTICES;

export const isNotice = (value: unknown): value is Notice => typeof value === 'string' && Object.hasOwn(NOTICES, value);

/** The path with the notice appended */
export function withNotice(path: string, notice: Notice): string {
  return `${path}${path.includes('?') ? '&' : '?'}notice=${notice}`;
}
