import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../lib/supabase';

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthenticated' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await context.request.json();
    const { ephemeralPublicKey } = body;

    if (!ephemeralPublicKey) {
      return new Response(
        JSON.stringify({ success: false, error: 'ephemeralPublicKey is required' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { data: handshake, error: insertError } = await supabase
      .from('device_handshake_requests')
      .insert({
        user_id: currentUser.id,
        ephemeral_public_key: ephemeralPublicKey,
        status: 'pending',
      })
      .select('id, expires_at, created_at')
      .single();

    if (insertError) {
      throw insertError;
    }

    return new Response(
      JSON.stringify({
        success: true,
        requestId: handshake.id,
        expiresAt: handshake.expires_at,
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message || 'Failed to initiate handshake' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthenticated' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const url = new URL(context.request.url);
  const requestId = url.searchParams.get('requestId');

  if (!requestId) {
    return new Response(
      JSON.stringify({ success: false, error: 'requestId parameter is required' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const { data: handshake, error: fetchError } = await supabase
      .from('device_handshake_requests')
      .select('id, status, encrypted_payload, expires_at, created_at')
      .eq('id', requestId)
      .eq('user_id', currentUser.id)
      .maybeSingle();

    if (fetchError) {
      throw fetchError;
    }

    if (!handshake) {
      return new Response(
        JSON.stringify({ success: false, error: 'Handshake request not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Check expiration
    if (handshake.expires_at && new Date(handshake.expires_at) < new Date() && handshake.status === 'pending') {
      return new Response(
        JSON.stringify({ success: true, status: 'expired' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        status: handshake.status,
        encryptedPayload: handshake.encrypted_payload,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message || 'Failed to check handshake status' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

export const PATCH: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthenticated' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await context.request.json();
    const { requestId, status, encryptedPayload } = body;

    if (!requestId || !status || !['approved', 'rejected'].includes(status)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Valid requestId and status (approved/rejected) are required' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { error: updateError } = await supabase
      .from('device_handshake_requests')
      .update({
        status,
        encrypted_payload: encryptedPayload || null,
      })
      .eq('id', requestId)
      .eq('user_id', currentUser.id);

    if (updateError) {
      throw updateError;
    }

    return new Response(
      JSON.stringify({ success: true, message: `Handshake ${status}` }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message || 'Failed to update handshake' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
