/**
 * Codes by mail and the secrets around a sign-in that still waits for its
 * second factor (migration 20261229150000_second_factor.sql). The browser's
 * cookie holds one random secret; the server derives everything else from it:
 * the digest that finds the attempt, the key for the digests of the codes and
 * the key that seals the waiting session. So the database alone says nothing
 * about a code and opens no session. Pure, server only.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, randomInt } from 'node:crypto';
import { isObject } from '../validate';

/** Without 0, 1, I and O, which are easily mixed up: 32 characters, 40 bits a code */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;
const SECRET = /^[A-Za-z0-9_-]{43}$/;

export const makeCode = (pick: (max: number) => number = randomInt): string => Array.from({ length: CODE_LENGTH }, () => ALPHABET[pick(ALPHABET.length)]).join('');

/** As it stands in the mail: two groups of four */
export const showCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

/** What was typed, without spaces, dashes and case; null when it can't be a code */
export function readCode(typed: string): string | null {
  const code = typed.replace(/[\s\-\u2010-\u2015]/g, '').toUpperCase();
  return code.length === CODE_LENGTH && [...code].every((char) => ALPHABET.includes(char)) ? code : null;
}

export const makeSecret = (): string => randomBytes(32).toString('base64url');
export const isSecret = (value: unknown): value is string => typeof value === 'string' && SECRET.test(value);

/** Finds an attempt or a remembered device; says nothing about the secret */
export const secretHash = (secret: string): string => createHash('sha256').update(`realm-secret\0${secret}`).digest('hex');

const keyFor = (secret: string, use: 'code' | 'session'): Buffer => Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), `realm sign-in ${use}`, 32));

export const codeHash = (secret: string, code: string): string => createHmac('sha256', keyFor(secret, 'code')).update(code).digest('hex');

export interface SessionTokens {
  access_token: string;
  refresh_token: string;
}

/** The session, readable only with the secret (AES-256-GCM: iv, tag, text) */
export function sealSession(secret: string, { access_token, refresh_token }: SessionTokens): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFor(secret, 'session'), iv);
  const text = Buffer.concat([cipher.update(JSON.stringify({ access_token, refresh_token }), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), text]).toString('base64');
}

export function openSession(secret: string, sealed: string): SessionTokens | null {
  try {
    const bytes = Buffer.from(sealed, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', keyFor(secret, 'session'), bytes.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(bytes.subarray(12, 28));
    const value: unknown = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
    if (!isObject(value) || typeof value.access_token !== 'string' || typeof value.refresh_token !== 'string') return null;
    return { access_token: value.access_token, refresh_token: value.refresh_token };
  } catch {
    return null;
  }
}

/** Where the mail went, without telling somebody who only knows the password the address: a•••••r@example.org */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  const name = [...email.slice(0, at)];
  return `${name[0] ?? ''}•••••${name.length > 2 ? name.at(-1) : ''}${email.slice(at)}`;
}
