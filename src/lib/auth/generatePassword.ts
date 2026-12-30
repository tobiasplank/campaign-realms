/**
 * A strong password made on the device: 20 characters without look-alikes
 * (no l, I, 1, O, 0, o). It is neither sent nor kept anywhere; whoever takes
 * it keeps it in a password manager.
 */
import { checkPassword, type AboutMember, type PasswordKind } from './passwordRules';

export const GENERATED_LENGTH = 20;
const SIGNS = 'abcdefghijkmnpqrstuvwxyz' + 'ABCDEFGHJKLMNPQRSTUVWXYZ' + '23456789' + '!#$%&*+-=?@_';
/** Bytes from here on would make the first signs more likely, so they are drawn again */
const FAIR_BELOW = 256 - (256 % SIGNS.length);

/** Fills the bytes with chance, `crypto.getRandomValues` outside of tests */
export type FillRandom = (bytes: Uint8Array<ArrayBuffer>) => unknown;

function draw(fill: FillRandom): string {
  let password = '';
  while (password.length < GENERATED_LENGTH) {
    const bytes = new Uint8Array(GENERATED_LENGTH);
    fill(bytes);
    for (const byte of bytes) if (byte < FAIR_BELOW && password.length < GENERATED_LENGTH) password += SIGNS.charAt(byte % SIGNS.length);
  }
  return password;
}

/** Draws until the rules pass, so a proposal is never refused */
export function generatePassword(kind: PasswordKind, common: ReadonlySet<string>, about?: AboutMember, fill: FillRandom = (bytes) => crypto.getRandomValues(bytes)): string {
  for (;;) {
    const password = draw(fill);
    if (checkPassword(password, kind, common, about).ok) return password;
  }
}
