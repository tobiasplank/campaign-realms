/**
 * SRD overlay for platform admins (plan 20261214_plan_content_images_and_srd_editing.md,
 * phase I1).
 *
 * GET     ?kind=&slug=  the original entry (all languages) and its override
 * GET     without query: the SRD index of every kind (names with admin changes),
 *         the language names, every override (changed parts, image) and the
 *         versions of the painted pictures
 * GET     ?kind=&slug=&painted=<version>  the painted picture (AVIF)
 * PUT     { kind, slug, revision, name, description, data, image } stores
 *         the override; `revision` 0 creates it, otherwise it must match the
 *         stored one (409 when someone else saved in between); null clears a part
 * POST    form { kind, slug, file } uploads an image (WebP or JPEG, 1 MiB) to
 *         the `srd-images` bucket and returns its path; it shows once a PUT
 *         names it (an unused upload is replaced by the next one)
 * DELETE  ?kind=&slug=  resets the entry to the SRD and deletes its images
 *
 * Writes use the service role after the admin check and are logged in
 * admin_audit_logs. Mechanics are validated like campaign content.
 */
import type { APIRoute } from 'astro';
import { json, readFormBody, readJsonBody } from '../../../lib/http';
import { objectWith } from '../../../lib/validate';
import { adminRequest } from '../../../lib/auth/admin';
import { logAdminAction, getClientIp } from '../../../lib/audit';
import { isSlug, parseSrdEntry, SRD_RULESET, SRD_TABLE_BY_KIND, toContentKind, type ContentKind } from '../../../lib/srd/content';
import { validateContentData } from '../../../lib/srd/schema';
import { parseOverrideText, parseSrdImage, parseSrdOverride, imageFormat, srdImagePath, type SrdImage } from '../../../lib/srd/overrides';
import { SRD_IMAGE_BUCKET } from '../../../lib/assets';
import { defaultPicturesOf, defaultPictureVersion, readDefaultPicture } from '../../../lib/srd/defaultPictures';
import { isPictureKind, largeOf, packKindOf, PICTURE_KINDS } from '../../../lib/srd/pictureKinds';
import { loadSrdIndex, loadSrdLanguageNames } from '../../../lib/srd/load';
import type { Database, Json } from '../../../types/database.types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { type Locale, translate } from '../../../i18n';
import { errorCode, logApiError } from '../../../lib/api/errors';
import { allPages } from '../../../lib/api/paging';

const MAX_BODY_BYTES = 300_000;
const COLUMNS = 'kind, slug, name, description, data, image, revision, updated_at';

const fail = (key: string, status: number, locale: Locale) => json({ success: false, error: translate(locale, `adminSrd.errors.${key}`) }, status);

/** The admin check and the service client every method needs */
async function adminContext(context: Parameters<APIRoute>[0]) {
  const gate = await adminRequest(context.locals);
  if (!gate.ok) return { ok: false, response: gate.response } as const;
  return { ok: true, locale: gate.locale, admin: gate.db, userId: gate.userId } as const;
}

function target(url: URL): { kind: ContentKind; slug: string } | null {
  const kind = toContentKind(url.searchParams.get('kind') ?? undefined);
  const slug = url.searchParams.get('slug');
  return kind && isSlug(slug) ? { kind, slug } : null;
}

export const GET: APIRoute = async (context) => {
  const ctx = await adminContext(context);
  if (!ctx.ok) return ctx.response;
  const { admin, locale } = ctx;
  const entry = target(context.url);

  if (!entry) {
    const rows = await allPages('admin-srd', (from, to) =>
      admin.from('srd_overrides').select(COLUMNS).eq('ruleset', SRD_RULESET).order('updated_at', { ascending: false }).order('kind').order('slug').range(from, to),
    );
    if (!rows) return fail('loadFailed', 500, locale);
    const overrides = rows.flatMap((row) => {
      const override = parseSrdOverride(row);
      if (!override) return [];
      return [{ kind: override.kind, slug: override.slug, name: override.name !== null, description: override.description !== null, data: override.data !== null, image: override.image, updatedAt: override.updatedAt }];
    });
    const [entries, languages] = await Promise.all([loadSrdIndex(admin, locale), loadSrdLanguageNames(admin, locale)]);
    const painted = PICTURE_KINDS.flatMap((kind) => defaultPicturesOf(kind).map(({ slug, version }) => ({ kind, slug, version })));
    return json({ success: true, entries, languages, overrides, painted });
  }

  const wanted = context.url.searchParams.get('painted');
  if (wanted !== null) {
    if (!isPictureKind(entry.kind) || defaultPictureVersion(entry.kind, entry.slug) !== wanted) return fail('notFound', 404, locale);
    try {
      return new Response(await readDefaultPicture(entry.kind, entry.slug, largeOf(packKindOf(entry.kind)) ? 'large' : 'small'), { headers: { 'Content-Type': 'image/avif', 'Cache-Control': 'private, max-age=31536000, immutable' } });
    } catch (err) {
      logApiError('admin-srd', 'Reading a painted picture failed', err);
      return fail('loadFailed', 500, locale);
    }
  }

  const [{ data: row, error }, { data: stored, error: storedError }] = await Promise.all([
    admin.from(SRD_TABLE_BY_KIND[entry.kind]).select('id, ruleset, slug, name, description, data').eq('ruleset', SRD_RULESET).eq('slug', entry.slug).maybeSingle(),
    admin.from('srd_overrides').select(COLUMNS).eq('ruleset', SRD_RULESET).eq('kind', entry.kind).eq('slug', entry.slug).maybeSingle(),
  ]);
  if (error || storedError) {
    console.error('[admin-srd] Loading an entry failed:', (error ?? storedError)?.code);
    return fail('loadFailed', 500, locale);
  }
  const original = row ? parseSrdEntry(row) : null;
  if (!original) return fail('notFound', 404, locale);
  // The override travels as its row; the browser parses it with the same parser
  const override = stored && parseSrdOverride(stored) ? stored : null;
  return json({ success: true, original: { kind: entry.kind, slug: original.slug, name: original.name, description: original.description, data: original.data }, override });
};

interface PutBody {
  kind: ContentKind;
  slug: string;
  revision: number;
  name: Json | null;
  description: Json | null;
  data: Json | null;
  image: SrdImage | null;
}

/** Narrows the body; a string names the error */
function parseBody(value: unknown): PutBody | string {
  const body = objectWith(value, ['kind', 'slug', 'revision', 'name', 'description', 'data', 'image']);
  if (!body) return 'invalidRequest';
  const { kind: rawKind, slug, revision, name, description, data, image } = body;
  const kind = toContentKind(typeof rawKind === 'string' ? rawKind : undefined);
  if (!kind || !isSlug(slug) || !Number.isInteger(revision) || (revision as number) < 0) return 'invalidRequest';
  const parsedName = name === null || name === undefined ? null : parseOverrideText(name);
  const parsedDescription = description === null || description === undefined ? null : parseOverrideText(description);
  if ((name != null && !parsedName) || (description != null && !parsedDescription)) return 'invalidText';
  if (data != null && (typeof data !== 'object' || Array.isArray(data) || validateContentData(kind, data).length > 0)) return 'invalidData';
  const parsedImage = image === null || image === undefined ? null : parseSrdImage(image);
  if (image != null && (!parsedImage || !parsedImage.path.startsWith(`${kind}/${slug}/`))) return 'invalidImage';
  return { kind, slug, revision: revision as number, name: parsedName as Json | null, description: parsedDescription as Json | null, data: (data ?? null) as Json | null, image: parsedImage };
}

export const PUT: APIRoute = async (context) => {
  const ctx = await adminContext(context);
  if (!ctx.ok) return ctx.response;
  const { admin, locale, userId } = ctx;
  const read = await readJsonBody(context.request, MAX_BODY_BYTES);
  if (!read.ok) return fail('invalidRequest', read.status, locale);
  const body = parseBody(read.value);
  if (typeof body === 'string') return fail(body, 400, locale);

  const { data: exists } = await admin.from(SRD_TABLE_BY_KIND[body.kind]).select('slug').eq('ruleset', SRD_RULESET).eq('slug', body.slug).maybeSingle();
  if (!exists) return fail('notFound', 404, locale);
  const { data: current } = await admin.from('srd_overrides').select(COLUMNS).eq('ruleset', SRD_RULESET).eq('kind', body.kind).eq('slug', body.slug).maybeSingle();
  const before = current ? parseSrdOverride(current) : null;
  if ((before?.revision ?? 0) !== body.revision) return fail('conflict', 409, locale);

  const empty = body.name === null && body.description === null && body.data === null && body.image === null;
  const values = { name: body.name, description: body.description, data: body.data, image: body.image as unknown as Json | null, updated_by: userId };
  let saved = null;
  if (empty) {
    if (before) await admin.from('srd_overrides').delete().eq('ruleset', SRD_RULESET).eq('kind', body.kind).eq('slug', body.slug).eq('revision', body.revision);
  } else if (before) {
    const { data, error } = await admin.from('srd_overrides').update({ ...values, revision: body.revision + 1 }).eq('ruleset', SRD_RULESET).eq('kind', body.kind).eq('slug', body.slug).eq('revision', body.revision).select(COLUMNS).maybeSingle();
    if (error) return writeError(error, locale);
    if (!data) return fail('conflict', 409, locale);
    saved = data;
  } else {
    const { data, error } = await admin.from('srd_overrides').insert({ ruleset: SRD_RULESET, kind: body.kind, slug: body.slug, ...values }).select(COLUMNS).single();
    if (error) return error.code === '23505' ? fail('conflict', 409, locale) : writeError(error, locale);
    saved = data;
  }

  // Replaced images and unused uploads leave the bucket
  await pruneImages(admin, body.kind, body.slug, empty ? null : body.image?.path ?? null);
  await logAdminAction({
    adminId: userId,
    action: empty ? 'srd.reset' : 'srd.override',
    targetType: 'srd',
    targetId: null,
    metadata: { kind: body.kind, slug: body.slug, parts: { name: body.name !== null, description: body.description !== null, data: body.data !== null, image: body.image !== null } },
    ipAddress: getClientIp(context.request),
    client: admin,
  });
  return json({ success: true, override: saved });
};

const MAX_IMAGE_BYTES = 1024 * 1024;

export const POST: APIRoute = async (context) => {
  const ctx = await adminContext(context);
  if (!ctx.ok) return ctx.response;
  const { admin, locale, userId } = ctx;
  // Capped before parsing, the declared length and the bytes actually sent
  const read = await readFormBody(context.request, MAX_IMAGE_BYTES + 4096);
  if (!read.ok) return fail(read.status === 413 ? 'imageTooLarge' : 'invalidRequest', read.status, locale);
  const form = read.form;
  const kind = toContentKind(form.get('kind')?.toString());
  const slug = form.get('slug')?.toString();
  const file = form.get('file');
  if (!kind || !isSlug(slug) || !(file instanceof File)) return fail('invalidRequest', 400, locale);
  if (file.size > MAX_IMAGE_BYTES) return fail('imageTooLarge', 413, locale);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = imageFormat(bytes);
  if (!format) return fail('invalidImage', 400, locale);
  const { data: exists } = await admin.from(SRD_TABLE_BY_KIND[kind]).select('slug').eq('ruleset', SRD_RULESET).eq('slug', slug).maybeSingle();
  if (!exists) return fail('notFound', 404, locale);

  const path = srdImagePath(kind, slug, crypto.randomUUID(), format);
  const { error } = await admin.storage.from(SRD_IMAGE_BUCKET).upload(path, bytes, { contentType: format === 'webp' ? 'image/webp' : 'image/jpeg', upsert: false });
  if (error) {
    console.error('[admin-srd] Uploading an image failed:', errorCode(error));
    return fail('saveFailed', 500, locale);
  }
  await logAdminAction({ adminId: userId, action: 'srd.image_upload', targetType: 'srd', targetId: null, metadata: { kind, slug, bytes: bytes.length }, ipAddress: getClientIp(context.request), client: admin });
  return json({ success: true, path });
};

export const DELETE: APIRoute = async (context) => {
  const ctx = await adminContext(context);
  if (!ctx.ok) return ctx.response;
  const { admin, locale, userId } = ctx;
  const entry = target(context.url);
  if (!entry) return fail('invalidRequest', 400, locale);
  const { error } = await admin.from('srd_overrides').delete().eq('ruleset', SRD_RULESET).eq('kind', entry.kind).eq('slug', entry.slug);
  if (error) return writeError(error, locale);
  await pruneImages(admin, entry.kind, entry.slug, null);
  await logAdminAction({ adminId: userId, action: 'srd.reset', targetType: 'srd', targetId: null, metadata: { kind: entry.kind, slug: entry.slug }, ipAddress: getClientIp(context.request), client: admin });
  return json({ success: true });
};

/** Removes every image of the entry except `keep` */
async function pruneImages(admin: SupabaseClient<Database>, kind: ContentKind, slug: string, keep: string | null) {
  const folder = `${kind}/${slug}`;
  const { data, error } = await admin.storage.from(SRD_IMAGE_BUCKET).list(folder, { limit: 100 });
  if (error) {
    console.error('[admin-srd] Listing images failed:', errorCode(error));
    return;
  }
  const paths = (data ?? []).map((file) => `${folder}/${file.name}`).filter((path) => path !== keep);
  if (paths.length === 0) return;
  const { error: removeError } = await admin.storage.from(SRD_IMAGE_BUCKET).remove(paths);
  if (removeError) console.error('[admin-srd] Removing images failed:', errorCode(removeError));
}

function writeError(error: { code?: string | null; message?: string | null }, locale: Locale): Response {
  if (['23514', '22023', '22P02'].includes(error.code ?? '')) return fail('invalidRequest', 400, locale);
  console.error('[admin-srd] Saving failed:', error.code);
  return fail('saveFailed', 500, locale);
}
