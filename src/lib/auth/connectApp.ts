/**
 * Connects an authenticator app from the browser: asks for its key, then
 * sends its first code. For the registration (CodeChoice.tsx) and the
 * settings (verifyApp.ts).
 */
import { readAnswer } from '../api/client';
import { apiFetch } from '../api/request';

export interface AppKey {
  factorId: string;
  /** Picture of the key as a data address */
  qrCode: string;
  secret: string;
}

export type AppKeyAnswer = { key: AppKey } | { problem: string | null; needsCode: boolean };

/** Starts over with a new key; `needsCode`: the session has to show a code first, the server has asked for it */
export async function requestAppKey(): Promise<AppKeyAnswer> {
  const response = await apiFetch('/api/auth/mfa/enroll', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
  const data = await readAnswer(response);
  const [factorId, qrCode, secret] = [data.text('factorId'), data.text('qrCode'), data.text('secret')];
  if (response.ok && data.flag('success') && factorId && qrCode && secret) return { key: { factorId, qrCode, secret } };
  return { problem: data.text('error') ?? null, needsCode: data.text('code') === 'mfaRequired' };
}

export type AppCodeAnswer = { on: true; recoveryCodes?: string[] } | { on: false; problem: string | null; wrongCode: boolean };

/** From here on the account needs the app; the answer brings its recovery codes */
export async function sendFirstAppCode(factorId: string, code: string): Promise<AppCodeAnswer> {
  const response = await apiFetch('/api/auth/mfa/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ factorId, code }),
  });
  const data = await readAnswer(response);
  if (response.ok && data.flag('success')) return { on: true, recoveryCodes: data.texts('recoveryCodes') };
  return { on: false, problem: data.text('error') ?? null, wrongCode: response.status === 400 };
}

/** In groups of four, easier to read and to type by hand */
export const groupedKey = (secret: string): string => secret.match(/.{1,4}/g)?.join(' ') ?? '';
