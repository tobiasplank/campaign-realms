import type { APIRoute } from 'astro';
import { json } from '../../../lib/http';
import { characterRequest, characterWriteError } from '../../../lib/characters/server';

/**
 * Creates an empty draft (plan section 6.9). The browser needs the id
 * before it can seal sections, because the AAD binds every ciphertext to
 * it; the sections follow with PUT /api/characters/[id]/sections/[section].
 * Duplicates are created the same way, so the server never learns which
 * character a copy came from.
 */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale } = request;

  const { data, error } = await supabase
    .from('characters')
    .insert({ owner_id: userId })
    .select('id, public_id, key_version')
    .single();
  if (error || !data) return characterWriteError(error ?? {}, locale);

  return json({ success: true, id: data.id, publicId: data.public_id, keyVersion: data.key_version }, 201);
};
