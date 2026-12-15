/**
 * POST { severity, keyVersion, iv, ciphertext }: the actor adds encrypted
 * details to their own fresh log entry and sets its severity
 * (public.enrich_campaign_log checks actor, age, floor and key version).
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull, SEALED_BODY_BYTES } from '../../../../../../lib/http';
import { objectWith } from '../../../../../../lib/validate';
import { UUID } from '../../../../../../lib/characters/server';
import { contentError, contentRequest, contentWriteError } from '../../../../../../lib/campaignContent/server';
import { isLogSeverity } from '../../../../../../lib/campaign/logs';

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const logId = context.params.logId ?? '';
  if (!UUID.test(logId)) return contentError('notFound', 404, locale);
  const body = objectWith(await readJsonOrNull(context.request, SEALED_BODY_BYTES), ['severity', 'keyVersion', 'iv', 'ciphertext']);
  if (!body) return contentError('invalidRequest', 400, locale);
  const { severity, keyVersion, iv, ciphertext } = body;
  if (!isLogSeverity(severity) || !Number.isInteger(keyVersion) || (keyVersion as number) < 1) return contentError('invalidRequest', 400, locale);
  if (typeof iv !== 'string' || typeof ciphertext !== 'string' || !BASE64.test(iv) || !BASE64.test(ciphertext)) {
    return contentError('invalidRequest', 400, locale);
  }
  const { error } = await supabase.rpc('enrich_campaign_log', {
    p_log_id: logId,
    p_severity: severity,
    p_key_version: keyVersion as number,
    p_iv: iv,
    p_details: ciphertext,
  });
  if (error) return contentWriteError(error, locale);
  return json({ success: true });
};
