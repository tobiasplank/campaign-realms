/** Connecting an authenticator app from the browser: what the page learns from each answer of the server. */
import { afterEach, expect, it, vi } from 'vitest';
import { groupedKey, requestAppKey, sendFirstAppCode } from '../connectApp';
import { recoveryCodesText } from '../recoveryCodeText';

const answer = vi.hoisted(() => ({ status: 200, body: {} as object, sent: '' }));
vi.mock('../../api/request', () => ({
  apiFetch: async (_url: string, init: RequestInit) => {
    answer.sent = typeof init.body === 'string' ? init.body : '';
    return Response.json(answer.body, { status: answer.status });
  },
}));
const say = (status: number, body: object) => Object.assign(answer, { status, body });

afterEach(() => vi.restoreAllMocks());

it('takes a key only when nothing of it is missing', async () => {
  const key = { factorId: 'f', qrCode: 'data:image/svg+xml,x', secret: 'ABCD' };
  say(200, { success: true, ...key, uri: 'otpauth://x' });
  expect(await requestAppKey()).toEqual({ key });
  say(200, { success: true, factorId: 'f' });
  expect(await requestAppKey()).toEqual({ problem: null, needsCode: false });
});

it('says when the session has to show a code first', async () => {
  say(401, { success: false, code: 'mfaRequired', error: 'Confirm first' });
  expect(await requestAppKey()).toEqual({ problem: 'Confirm first', needsCode: true });
});

it('hands on the recovery codes, or whether the code was wrong', async () => {
  say(200, { success: true, recoveryCodes: ['AAAA-BBBB'] });
  expect(await sendFirstAppCode('f', '123456')).toEqual({ on: true, recoveryCodes: ['AAAA-BBBB'] });
  expect(answer.sent).toBe('{"factorId":"f","code":"123456"}');
  say(400, { success: false, error: 'Wrong' });
  expect(await sendFirstAppCode('f', '123456')).toEqual({ on: false, problem: 'Wrong', wrongCode: true });
  say(500, {});
  expect(await sendFirstAppCode('f', '123456')).toEqual({ on: false, problem: null, wrongCode: false });
});

it('writes the key in groups and the codes one below the other', () => {
  expect(groupedKey('ABCDEFGHIJ')).toBe('ABCD EFGH IJ');
  expect(recoveryCodesText(['AAAA-BBBB', 'CCCC-DDDD'], { fileHeader: 'Codes', fileFooter: 'Keep' })).toBe('Codes\n\n1. AAAA-BBBB\n2. CCCC-DDDD\n\nKeep');
});
