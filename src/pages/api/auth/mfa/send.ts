/**
 * POST /api/auth/mfa/send: one more mail with a code for the sign-in this
 * browser waits in. The database limits how many (migration
 * 20261229150000_second_factor.sql).
 */
import type { APIRoute } from 'astro';
import { sendAnotherCode, type CodeSent } from '../../../../lib/auth/signInAttempt';
import { json } from '../../../../lib/http';
import { errorCode } from '../../../../lib/api/errors';

const ANSWERS: Record<Exclude<CodeSent, 'added'>, { text: string; status: number }> = {
  wait: { text: 'auth.code.wait', status: 429 },
  enough: { text: 'auth.code.enough', status: 429 },
  gone: { text: 'auth.code.gone', status: 401 },
  tooManyMails: { text: 'auth.errors.tooManyMails', status: 429 },
  codeMailFailed: { text: 'auth.errors.codeMailFailed', status: 503 },
  tryLater: { text: 'auth.errors.tryLater', status: 503 },
};

export const POST: APIRoute = async (context) => {
  const { t } = context.locals;
  try {
    const sent = await sendAnotherCode(context);
    if (sent === 'added') return json({ success: true, message: t('auth.code.sentAgain') });
    const { text, status } = ANSWERS[sent];
    return json({ success: false, error: t(text), ...(sent === 'gone' ? { restart: true } : {}) }, status);
  } catch (err) {
    console.error('[auth] Sending another code failed:', errorCode(err));
    return json({ success: false, error: t('api.serverError') }, 500);
  }
};
