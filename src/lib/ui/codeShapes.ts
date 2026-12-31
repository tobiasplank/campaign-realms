/**
 * The codes members type or paste: mailed codes, codes from an authenticator
 * app, recovery codes and invites. Which groups they stand in and what counts
 * as one in a typed or pasted text. The field itself: codeField.ts. Pure.
 */
import { isInviteCode, normalizeInviteCode } from '../campaign/invites';

export type CodeShape = 'mail' | 'app' | 'recovery' | 'invite';

/** Between two groups stands a fixed dash; nobody has to type it */
export const CODE_GROUPS: Record<CodeShape, readonly number[]> = { mail: [4, 4], app: [6], recovery: [4, 4], invite: [5, 5] };

export const isCodeShape = (value: unknown): value is CodeShape => typeof value === 'string' && Object.hasOwn(CODE_GROUPS, value);
export const codeLength = (shape: CodeShape): number => CODE_GROUPS[shape].reduce((sum, size) => sum + size, 0);

const letters = (text: string): string => text.replace(/[^0-9A-Za-z]/g, '').toUpperCase();

/** What of a typed text goes into the field: no dashes, no spaces, capital letters, no more than fits */
export function cleanCode(shape: CodeShape, text: string): string {
  const typed = shape === 'app' ? text.replace(/\D/g, '') : shape === 'invite' ? letters(text).replace(/O/g, '0').replace(/[IL]/g, '1') : letters(text);
  return typed.slice(0, codeLength(shape));
}

// Mailed and recovery codes have no 0, 1, I and O (signInCode.ts, recoveryCodes.ts)
const GROUPED = { mail: /(?<![0-9A-Z])[2-9A-HJ-NP-Z]{4}[-\u2010-\u2015][2-9A-HJ-NP-Z]{4}(?![0-9A-Z])/i, app: /(?<!\d)\d{3}\s?\d{3}(?!\d)/, invite: /(?<![0-9A-Z])[0-9A-Z]{5}[-\u2010-\u2015][0-9A-Z]{5}(?![0-9A-Z])/i };

/** Whether a pasted text is something else than a code or a part of one: a wrong link, a sentence */
export const isOtherText = (shape: CodeShape, text: string): boolean => wholeCode(shape, text) === null && letters(text).length > codeLength(shape);

/** The one whole code a pasted text brings, also from a sentence around it or an invite link; null without one */
export function wholeCode(shape: CodeShape, text: string): string | null {
  if (shape === 'invite') {
    const code = [text, GROUPED.invite.exec(text)?.[0] ?? ''].map(normalizeInviteCode).find(isInviteCode);
    return code ?? null;
  }
  const only = shape === 'app' ? text.replace(/[\s\-\u2010-\u2015]/g, '') : letters(text);
  if (only.length === codeLength(shape) && (shape !== 'app' || /^\d+$/.test(only))) return only;
  const found = GROUPED[shape === 'app' ? 'app' : 'mail'].exec(text)?.[0];
  return found ? cleanCode(shape, found) : null;
}
