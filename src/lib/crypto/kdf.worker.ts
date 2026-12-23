/**
 * Derives vault keys beside the page (package S5 of
 * documentation/20261223_audit_2a_fixplan.md, finding A2-P-9). Answers null
 * when this device can't run Argon2id here.
 */
import { objectWith } from '../validate';
import { argon2Key } from './argon2';
import { answerCalls } from './workerCalls';

answerCalls(async (body) => {
  const input = objectWith(body, ['password', 'salt', 'iterations', 'memorySizeKb']);
  if (!input) return null;
  const { password, salt, iterations, memorySizeKb } = input;
  if (typeof password !== 'string' || !(salt instanceof Uint8Array) || typeof iterations !== 'number' || typeof memorySizeKb !== 'number') return null;
  return argon2Key({ password, salt, iterations, memorySizeKb }).catch(() => null);
});
