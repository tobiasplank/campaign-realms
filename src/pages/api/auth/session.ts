/**
 * GET /api/auth/session: whether this browser is signed in right now, asked by
 * pages rendered for an ended sign-in before they remove its keys
 * (src/lib/auth/sessionEnd.ts). Says nothing about whose sign-in it is.
 */
import type { APIRoute } from 'astro';
import { sessionStateOf } from '../../../lib/auth/sessionEnd';
import { json } from '../../../lib/http';
import { hasSessionCookies } from '../../../lib/supabase';

export const GET: APIRoute = ({ locals, request }) => {
  const response = json({ success: true, state: sessionStateOf(locals.user !== null, locals.sessionEnded === true, hasSessionCookies(request)) });
  response.headers.set('Cache-Control', 'no-store');
  return response;
};
