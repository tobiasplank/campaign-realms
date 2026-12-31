/**
 * Release notes for platform admins (plan
 * 20261221_plan_next_stage/01_versioning.md, phase 3).
 *
 * GET     every note: proposals of the build, notes from before the console,
 *         stored drafts and published notes; and the versions a note may name
 * PUT     { id, revision, action, content } with `draft` (gaps allowed, only
 *         admins see it) or `publish` (complete, members see it at once);
 *         `revision` 0 creates the row, otherwise it must match the stored one
 * PATCH   { notes: [{ id, revision }] } publishes what waits in each of them, as
 *         it is stored here; one that is incomplete or was changed meanwhile
 *         stays as it is and is named in `failed`, the others go online
 * POST    form { id, file } uploads a screenshot (WebP or JPEG, 1 MiB) and
 *         returns its path; the first PUT that doesn't name it removes it
 * DELETE  ?id=  removes the stored note with its screenshots: a proposal waits
 *         again, a note from before the console shows its earlier text again
 *
 * Writes use the service role after the admin check and are logged in
 * admin_audit_logs.
 */
import type { APIRoute } from 'astro';
import type { SupabaseClient } from '@supabase/supabase-js';
import history from '../../../data/version-history.json';
import { translate, type Locale } from '../../../i18n';
import { errorCode, logApiError } from '../../../lib/api/errors';
import { RELEASE_IMAGE_BUCKET } from '../../../lib/assets';
import { getClientIp, logAdminAction } from '../../../lib/audit';
import { adminRequest } from '../../../lib/auth/admin';
import { json, readFormBody, readJsonObject } from '../../../lib/http';
import { ONLINE_NOTES, RELEASE_PROPOSALS } from '../../../lib/releases/catalog';
import { imagePathsOf, isReleaseId, parseNoteContent, pendingContent, PUBLISH_MAX, uploadedImage, type AdminNote, type NoteContent } from '../../../lib/releases/notes';
import { forgetReleaseNotes } from '../../../lib/releases/store';
import { imageFormat } from '../../../lib/srd/overrides';
import { builtReleases } from '../../../lib/versions/current';
import { parseVersionHistory } from '../../../lib/versions/history';
import { isObject, objectWith } from '../../../lib/validate';
import { formatVersion } from '../../../lib/versions/version';
import type { Database, Json } from '../../../types/database.types';

const COLUMNS = 'id, draft, published, revision';
const MAX_BODY_BYTES = 32_000;
const MAX_PUBLISH_BYTES = 80_000;
/** Notes published beside each other */
const PUBLISH_AT_ONCE = 8;
const MAX_IMAGE_BYTES = 1024 * 1024;

const fail = (key: string, status: number, locale: Locale) => json({ success: false, error: translate(locale, `versions.notes.errors.${key}`) }, status);

/** Newest first: the versions of this build, then the ones that went online before */
const versions = (): string[] => [
  ...builtReleases().map(({ version }) => version).reverse(),
  ...(parseVersionHistory(history) ?? []).filter((row) => row.online).map((row) => formatVersion(row.version)).reverse(),
];

type AdminGate = Extract<Awaited<ReturnType<typeof adminRequest>>, { ok: true }>;
type Row = Pick<Database['public']['Tables']['release_notes']['Row'], 'id' | 'draft' | 'published' | 'revision'>;

const adminNote = (id: string, row: Row | undefined): AdminNote => ({
  id,
  revision: row?.revision ?? 0,
  proposal: RELEASE_PROPOSALS.get(id) ?? null,
  draft: row?.draft ? parseNoteContent(row.draft, { draft: true }) : null,
  published: row?.published ? parseNoteContent(row.published) : null,
  online: ONLINE_NOTES.has(id),
});

export const GET: APIRoute = async ({ locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { data, error } = await gate.db.from('release_notes').select(COLUMNS).order('id', { ascending: false }).limit(1000);
  if (error) {
    logApiError('admin-releases', 'Loading the notes failed', error);
    return fail('loadFailed', 500, gate.locale);
  }
  const rows = new Map(data.map((row) => [row.id, row]));
  const ids = [...new Set([...RELEASE_PROPOSALS.keys(), ...rows.keys()])].sort().reverse();
  return json({ success: true, notes: ids.map((id) => adminNote(id, rows.get(id))), versions: versions() });
};

export const PUT: APIRoute = async ({ locals, request }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { locale } = gate;
  const read = await readJsonObject(request, ['id', 'revision', 'action', 'content'], MAX_BODY_BYTES);
  if (!read.ok) return fail('invalidRequest', read.status, locale);
  const { id, revision, action } = read.value;
  if (!isReleaseId(id) || !isRevision(revision) || (action !== 'draft' && action !== 'publish')) return fail('invalidRequest', 400, locale);
  const publish = action === 'publish';
  const answer = await storeNote(gate, request, { id, revision, content: read.value.content, publish });
  return 'note' in answer ? json({ success: true, note: answer.note }) : fail(answer.failed, STATUS[answer.failed], locale);
};

export const PATCH: APIRoute = async ({ locals, request }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db, locale } = gate;
  const read = await readJsonObject(request, ['notes'], MAX_PUBLISH_BYTES);
  if (!read.ok) return fail('invalidRequest', read.status, locale);
  const wanted = parseWanted(read.value.notes);
  if (!wanted) return fail('invalidRequest', 400, locale);

  const { data, error } = await db.from('release_notes').select(COLUMNS).order('id', { ascending: false }).limit(1000);
  if (error) {
    logApiError('admin-releases', 'Loading the notes failed', error);
    return fail('loadFailed', 500, locale);
  }
  const rows = new Map(data.map((row) => [row.id, row]));
  const notes: AdminNote[] = [];
  const failed: { id: string; error: string }[] = [];
  for (let start = 0; start < wanted.length; start += PUBLISH_AT_ONCE) {
    await Promise.all(
      wanted.slice(start, start + PUBLISH_AT_ONCE).map(async ({ id, revision }) => {
        const content = pendingContent(adminNote(id, rows.get(id)));
        // Published or removed meanwhile: nothing waits there any more
        const answer = content ? await storeNote(gate, request, { id, revision, content, publish: true }) : { failed: 'conflict' as const };
        if ('note' in answer) notes.push(answer.note);
        else failed.push({ id, error: translate(locale, `versions.notes.errors.${answer.failed}`) });
      }),
    );
  }
  return json({ success: true, notes, failed });
};

const isRevision = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** The notes a request names, each once; null on anything unexpected */
function parseWanted(value: unknown): { id: string; revision: number }[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > PUBLISH_MAX) return null;
  const wanted = value.flatMap((entry) => {
    const fields = isObject(entry) ? objectWith(entry, ['id', 'revision']) : null;
    return fields && isReleaseId(fields.id) && isRevision(fields.revision) ? [{ id: fields.id, revision: fields.revision }] : [];
  });
  return wanted.length === value.length && new Set(wanted.map(({ id }) => id)).size === wanted.length ? wanted : null;
}

const STATUS = { invalidRequest: 400, incomplete: 400, conflict: 409, saveFailed: 500 } as const;

/** Stores a draft or publishes, when the note is still the one the admin saw */
async function storeNote(
  { db, userId }: AdminGate,
  request: Request,
  { id, revision, content: given, publish }: { id: string; revision: number; content: unknown; publish: boolean },
): Promise<{ note: AdminNote } | { failed: keyof typeof STATUS }> {
  const content: NoteContent | null = parseNoteContent(given, { draft: !publish });
  if (!content || (content.version !== null && !versions().includes(content.version))) return { failed: publish ? 'incomplete' : 'invalidRequest' };
  // A note shows only screenshots of its own
  if (imagePathsOf(content).some((path) => !path.startsWith(`${id}/`))) return { failed: 'invalidRequest' };

  // Our own parser made it: plain JSON
  const stored = JSON.parse(JSON.stringify(content)) as Json;
  const values = publish ? { draft: null, published: stored, published_at: new Date().toISOString(), updated_by: userId } : { draft: stored, updated_by: userId };
  const { data: row, error } = revision === 0
    ? await db.from('release_notes').insert({ id, ...values }).select(COLUMNS).maybeSingle()
    : await db.from('release_notes').update({ ...values, revision: revision + 1 }).eq('id', id).eq('revision', revision).select(COLUMNS).maybeSingle();
  if (error && error.code !== '23505') {
    logApiError('admin-releases', 'Saving a note failed', error);
    return { failed: 'saveFailed' };
  }
  if (!row) return { failed: 'conflict' };

  forgetReleaseNotes();
  const note = adminNote(id, row);
  await pruneImages(db, id, [note.draft, note.published].flatMap((entry) => (entry ? imagePathsOf(entry) : [])));
  await logAdminAction({ adminId: userId, action: publish ? 'release_note.publish' : 'release_note.draft', targetType: 'system', targetId: null, metadata: { note: id }, ipAddress: getClientIp(request), client: db });
  return { note };
}

export const POST: APIRoute = async ({ locals, request }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db, locale, userId } = gate;
  const read = await readFormBody(request, MAX_IMAGE_BYTES + 4096);
  if (!read.ok) return fail(read.status === 413 ? 'imageTooLarge' : 'invalidRequest', read.status, locale);
  const id = read.form.get('id');
  const file = read.form.get('file');
  if (!isReleaseId(id) || !(file instanceof File)) return fail('invalidRequest', 400, locale);
  if (file.size > MAX_IMAGE_BYTES) return fail('imageTooLarge', 413, locale);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = imageFormat(bytes);
  if (!format) return fail('invalidImage', 400, locale);

  const path = `${id}/${crypto.randomUUID()}.${format}`;
  const { error } = await db.storage.from(RELEASE_IMAGE_BUCKET).upload(path, bytes, { contentType: format === 'webp' ? 'image/webp' : 'image/jpeg', upsert: false });
  if (error) {
    console.error('[admin-releases] Uploading a screenshot failed:', errorCode(error));
    return fail('uploadFailed', 500, locale);
  }
  await logAdminAction({ adminId: userId, action: 'release_note.image_upload', targetType: 'system', targetId: null, metadata: { note: id, bytes: bytes.length }, ipAddress: getClientIp(request), client: db });
  return json({ success: true, image: uploadedImage(path) });
};

export const DELETE: APIRoute = async ({ locals, request, url }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db, locale, userId } = gate;
  const id = url.searchParams.get('id');
  if (!isReleaseId(id)) return fail('invalidRequest', 400, locale);
  const { error } = await db.from('release_notes').delete().eq('id', id);
  if (error) {
    logApiError('admin-releases', 'Removing a note failed', error);
    return fail('saveFailed', 500, locale);
  }
  forgetReleaseNotes();
  await pruneImages(db, id, []);
  await logAdminAction({ adminId: userId, action: 'release_note.remove', targetType: 'system', targetId: null, metadata: { note: id }, ipAddress: getClientIp(request), client: db });
  return json({ success: true, note: RELEASE_PROPOSALS.has(id) ? adminNote(id, undefined) : null });
};

/** Removes the screenshots of a note that neither its draft nor its published text names */
async function pruneImages(db: SupabaseClient<Database>, id: string, keep: readonly string[]) {
  const bucket = db.storage.from(RELEASE_IMAGE_BUCKET);
  const { data, error } = await bucket.list(id, { limit: 100 });
  if (error) {
    console.error('[admin-releases] Listing screenshots failed:', errorCode(error));
    return;
  }
  const paths = data.map((file) => `${id}/${file.name}`).filter((path) => !keep.includes(path));
  if (paths.length === 0) return;
  const { error: removeError } = await bucket.remove(paths);
  if (removeError) console.error('[admin-releases] Removing screenshots failed:', errorCode(removeError));
}
