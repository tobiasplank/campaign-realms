import type { APIRoute } from 'astro';

export const POST: APIRoute = async ({ locals, request, redirect }) => {
  try {
    await locals.supabase.auth.signOut();

    const contentType = request.headers.get('content-type') || '';
    const accept = request.headers.get('accept') || '';

    if (contentType.includes('application/json') || accept.includes('application/json')) {
      return new Response(
        JSON.stringify({ success: true, redirect: '/login' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return redirect('/login', 302);
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: 'serverError', details: err?.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

export const GET: APIRoute = async ({ locals, redirect }) => {
  try {
    await locals.supabase.auth.signOut();
  } catch {
    // Graceful error handling for signOut
  }
  return redirect('/login', 302);
};
