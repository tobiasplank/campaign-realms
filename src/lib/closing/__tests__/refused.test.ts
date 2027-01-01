/** Whether an account stays after its deletion was sent and something went wrong (plan 20261225_plan_account_deletion.md) */
import { expect, it } from 'vitest';
import { ServerMessageError } from '../../ui/serverMessage';
import { CodeAskedError, wasRefused } from '../client';

const answer = (status: number, text = 'No.') => new ServerMessageError(text, status);

it.each([
  ['the wrong password', answer(403)],
  ['other heirs', answer(409)],
  ['a password nobody could check', answer(503)],
  ['a code', new CodeAskedError('No.', 400, 'app')],
])('stays when the server says no: %s', (_what, err) => expect(wasRefused(err, false)).toBe(true));

it.each([
  ['a broken connection', new TypeError('NetworkError when attempting to fetch resource.')],
  ['an answer that is none', answer(502, '')],
  ['a server that lost its database', answer(504)],
])('may be going after %s', (_what, err) => expect(wasRefused(err, false)).toBe(false));

it('may be going when a second try finds no session', () => {
  expect(wasRefused(answer(401), false)).toBe(true);
  expect(wasRefused(answer(401), true)).toBe(false);
  expect(wasRefused(answer(409), true)).toBe(true);
});
