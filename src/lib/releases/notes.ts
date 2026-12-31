/**
 * Release notes ("What's new" and the versions page; plans
 * 20261219_plan_ui_feedback_round.md, phase 7, and
 * 20261221_plan_next_stage/01_versioning.md, phase 3): the strict parsers and
 * the pure rules for which notes a member sees.
 *
 * A note is a title, up to four short points and a picture, named
 * `<YYYYMMDD>-<slug>`; the optional `details` explain in a few sentences how
 * it works and show only in the large view of the versions page. The build brings proposals (src/data/releases/); a
 * platform admin checks, changes and publishes them in the admin console, and
 * only published notes reach members (table `release_notes`). The notes that
 * were online before that (src/data/releases/online/) keep their longer texts
 * until an admin publishes a note with the same id.
 *
 * Which notes an account has seen lives in its auth metadata
 * (`releases.seen`), so every device follows it.
 */
import { isArtId, type ArtId } from '../art';
import { isObject, isOneOf, isText, objectWith } from '../validate';
import { parseVersion } from '../versions/version';
import { RELEASE_AREAS, type ReleaseArea } from './areas';
import type { Locale } from '../../i18n';

export const RELEASE_AUDIENCES = ['all', 'dm', 'player'] as const;
export type ReleaseAudience = (typeof RELEASE_AUDIENCES)[number];

/** The date the change was merged, then a slug */
export const RELEASE_ID = /^(\d{8})-[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const RELEASE_ID_MAX = 80;
export const isReleaseId = (value: unknown): value is string => typeof value === 'string' && value.length <= RELEASE_ID_MAX && RELEASE_ID.test(value);
/** Screenshots a proposal brings live beside the public files, uploaded ones in the bucket `release-images` */
const RELEASE_IMAGE = /^(?:\/releases|\/api\/assets\/release-images)\/[a-z0-9-]+\/[a-z0-9-]+\.(?:webp|jpg)$/;

export const SLIDES_PER_NOTE_MAX = 4;
export const POINTS_MAX = 4;
/** Slides the dialog shows at once; further notes follow as a list to open */
export const DIALOG_SLIDES_MAX = 6;
/** Notes the account remembers as seen; older notes count as seen */
export const SEEN_MAX = 60;
export const TITLE_MAX = 80;
export const POINT_MAX = 140;
export const ALT_MAX = 160;
/** A few sentences; an empty line starts a new paragraph */
export const DETAILS_MAX = 1200;
const BODY_MAX = 600;

export type LocalizedText = Record<Locale, string>;
/** A screenshot per language; a missing one falls back to the other */
export type LocalizedImage = Partial<Record<Locale, string>>;

export interface ReleaseSlide {
  title: LocalizedText;
  /** Short points, never running text */
  points: LocalizedText[];
  /** How it works, for the large view */
  details?: LocalizedText;
  /** Only notes from before the admin console wrote them */
  body?: LocalizedText;
  /** A default artwork (public/art) or a screenshot */
  art?: ArtId;
  image?: LocalizedImage;
  /** Goes with `image`: what the screenshot shows */
  alt?: LocalizedText;
}

export interface ReleaseNote {
  id: string;
  /** Version of the application that brought the change; null when nobody named it */
  version: string | null;
  audience: ReleaseAudience;
  /** Highlights come first and get the large card */
  highlight: boolean;
  area: ReleaseArea;
  slides: ReleaseSlide[];
}

/** What the admin console edits: one note with one picture */
export interface NoteContent {
  version: string | null;
  audience: ReleaseAudience;
  highlight: boolean;
  area: ReleaseArea;
  title: LocalizedText;
  points: LocalizedText[];
  /** How it works, for the large view */
  details?: LocalizedText;
  art?: ArtId;
  image?: LocalizedImage;
  alt?: LocalizedText;
}

/** Drafts may have gaps; published notes and proposals have both languages */
function parseText(value: unknown, max: number, complete = true): LocalizedText | null {
  const fields = objectWith(value, ['en', 'de']);
  if (!fields) return null;
  const read = (text: unknown): string | null => (complete ? (isText(text, max) ? text.trim() : null) : typeof text === 'string' && text.length <= max ? text.trim() : null);
  const en = read(fields.en);
  const de = read(fields.de);
  return en === null || de === null ? null : { en, de };
}

function parseImage(value: unknown): LocalizedImage | null {
  const fields = objectWith(value, ['en', 'de']);
  if (!fields || Object.keys(fields).length === 0) return null;
  const image: LocalizedImage = {};
  for (const locale of ['en', 'de'] as const) {
    if (!(locale in fields)) continue;
    const path = fields[locale];
    if (typeof path !== 'string' || !RELEASE_IMAGE.test(path)) return null;
    image[locale] = path;
  }
  return image;
}

type Picture = Pick<ReleaseSlide, 'art' | 'image' | 'alt'>;

/** Artwork alone, or a screenshot with its description; an empty object without a picture */
function parsePicture(fields: Record<string, unknown>, complete = true): Picture | null {
  if ('art' in fields) return isArtId(fields.art) && !('image' in fields) && !('alt' in fields) ? { art: fields.art } : null;
  if (!('image' in fields)) return 'alt' in fields ? null : {};
  const image = parseImage(fields.image);
  const alt = parseText(fields.alt, ALT_MAX, complete);
  return image && alt ? { image, alt } : null;
}

/**
 * The content of a note, or null on anything unexpected. `draft` accepts
 * empty texts and a missing picture; everything else needs both languages, a
 * point and a picture.
 */
export function parseNoteContent(value: unknown, { draft = false } = {}): NoteContent | null {
  const fields = objectWith(value, ['version', 'audience', 'highlight', 'area', 'title', 'points', 'details', 'art', 'image', 'alt']);
  if (!fields || !isOneOf(RELEASE_AUDIENCES, fields.audience) || !isOneOf(RELEASE_AREAS, fields.area) || typeof fields.highlight !== 'boolean') return null;
  const version = fields.version ?? null;
  if (version !== null && (typeof version !== 'string' || !parseVersion(version))) return null;
  const title = parseText(fields.title, TITLE_MAX, !draft);
  if (!title || !Array.isArray(fields.points) || fields.points.length > POINTS_MAX || (!draft && fields.points.length === 0)) return null;
  const points = fields.points.map((point) => parseText(point, POINT_MAX, !draft));
  if (!points.every((point) => point !== null)) return null;
  const details = 'details' in fields ? parseText(fields.details, DETAILS_MAX, !draft) : undefined;
  if (details === null) return null;
  const picture = parsePicture(fields, !draft);
  if (!picture || (!draft && !picture.art && !picture.image)) return null;
  return { version, audience: fields.audience, highlight: fields.highlight, area: fields.area, title, points, ...(details && { details }), ...picture };
}

export function noteOf(id: string, { version, audience, highlight, area, ...slide }: NoteContent): ReleaseNote {
  return { id, version, audience, highlight, area, slides: [slide] };
}

function parseOnlineSlide(value: unknown): ReleaseSlide | null {
  const fields = objectWith(value, ['title', 'body', 'art']);
  const title = parseText(fields?.title, TITLE_MAX);
  const body = parseText(fields?.body, BODY_MAX);
  const picture = fields && parsePicture(fields);
  return title && body && picture ? { title, points: [], body, ...picture } : null;
}

/** A note that was online before the admin console wrote them (src/data/releases/online/), or null */
export function parseOnlineNote(id: string, value: unknown, version: string): ReleaseNote | null {
  const fields = objectWith(value, ['audience', 'highlight', 'area', 'slides']);
  if (!isReleaseId(id) || !fields || !isOneOf(RELEASE_AUDIENCES, fields.audience) || !isOneOf(RELEASE_AREAS, fields.area) || typeof fields.highlight !== 'boolean') return null;
  if (!Array.isArray(fields.slides) || fields.slides.length < 1 || fields.slides.length > SLIDES_PER_NOTE_MAX) return null;
  const slides = fields.slides.map(parseOnlineSlide);
  if (!slides.every((slide) => slide !== null)) return null;
  return { id, version, audience: fields.audience, highlight: fields.highlight, area: fields.area, slides };
}

/** The screenshot for a reader: their language, otherwise the other one */
export const imageFor = (image: LocalizedImage | undefined, locale: Locale): string | undefined => image?.[locale] ?? image?.en ?? image?.de;

const UPLOADED = '/api/assets/release-images/';
/** Address of an uploaded screenshot */
export const uploadedImage = (path: string): string => `${UPLOADED}${path}`;

/** Paths in the bucket of the uploaded screenshots a note names */
export const imagePathsOf = ({ image }: Pick<NoteContent, 'image'>): string[] =>
  Object.values(image ?? {}).flatMap((address) => (address.startsWith(UPLOADED) ? [address.slice(UPLOADED.length)] : []));

/** A note in the admin console */
export interface AdminNote {
  id: string;
  /** 0 while nothing is stored */
  revision: number;
  /** What the build suggests */
  proposal: NoteContent | null;
  draft: NoteContent | null;
  published: NoteContent | null;
  /** Members read an earlier, longer text while nothing is published */
  online: boolean;
}

/** Notes one request of the admin console may publish */
export const PUBLISH_MAX = 500;

/** What waits to be published: the draft, or the proposal nobody touched yet; null when members read the newest text */
export const pendingContent = (note: Pick<AdminNote, 'draft' | 'published' | 'proposal'>): NoteContent | null => note.draft ?? (note.published ? null : note.proposal);

export type MissingPart = { field: 'title' | 'points' | 'details' | 'alt'; language: Locale } | { field: 'picture' };

/** What a note lacks before it can be published, language after language (`parseNoteContent` refuses the same) */
export function missingParts(content: NoteContent): MissingPart[] {
  const missing = (['de', 'en'] as const).flatMap((language): MissingPart[] => [
    ...(content.title[language].trim() ? [] : [{ field: 'title', language } as const]),
    ...(content.points.length > 0 && content.points.every((point) => point[language].trim()) ? [] : [{ field: 'points', language } as const]),
    // An explanation is optional, but then it stands in both languages
    ...(content.details && !content.details[language].trim() ? [{ field: 'details', language } as const] : []),
    ...(content.image && !content.alt?.[language].trim() ? [{ field: 'alt', language } as const] : []),
  ]);
  return content.image || content.art ? missing : [...missing, { field: 'picture' }];
}

/** `Quests on the board` on 2026-12-22 as `20261222-quests-on-the-board`; null without a usable word */
export function newNoteId(title: string, day: string, taken: readonly string[]): string | null {
  const slug = title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join('-').slice(0, 50).replace(/-$/, '');
  if (!slug) return null;
  const base = `${day.replaceAll('-', '')}-${slug}`;
  let id = base;
  for (let count = 2; taken.includes(id); count += 1) id = `${base}-${count}`;
  return id;
}

/** What members read: published notes, and the older ones nobody replaced yet */
export function publishedNotes(online: readonly ReleaseNote[], published: readonly ReleaseNote[]): ReleaseNote[] {
  const replaced = new Set(published.map((note) => note.id));
  return newestFirst([...published, ...online.filter((note) => !replaced.has(note.id))]);
}

/** Newest first; ids start with the date, so the order of the ids is the order of the changes */
export const newestFirst = (notes: readonly ReleaseNote[]): ReleaseNote[] => [...notes].sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));

/** The ids an account stored as seen (auth metadata `releases.seen`) */
export function readSeenReleases(metadata: unknown): string[] {
  if (!isObject(metadata) || !isObject(metadata.releases) || !Array.isArray(metadata.releases.seen)) return [];
  return metadata.releases.seen.filter((id): id is string => typeof id === 'string' && RELEASE_ID.test(id)).slice(0, SEEN_MAX);
}

export interface Reader {
  /** Holds a Dungeon Master role in at least one campaign */
  dm: boolean;
  /** Holds a player or guest role in at least one campaign */
  player: boolean;
}

export const readerSees = (note: ReleaseNote, reader: Reader): boolean =>
  note.audience === 'all' || (note.audience === 'dm' ? reader.dm : reader.player || !reader.dm);

/** `YYYYMMDD` of an ISO timestamp, the form ids start with */
const dayOf = (iso: string): string => iso.slice(0, 10).replaceAll('-', '');

/**
 * The notes waiting for an account, newest first: not seen, among the newest
 * `SEEN_MAX` (older ones count as seen) and not older than the account, so a
 * new member doesn't get the whole history.
 */
export function unseenNotes(catalog: readonly ReleaseNote[], seen: readonly string[], accountCreatedAt: string): ReleaseNote[] {
  const since = dayOf(accountCreatedAt);
  return newestFirst(catalog)
    .slice(0, SEEN_MAX)
    .filter((note) => !seen.includes(note.id) && note.id.slice(0, 8) >= since);
}

/** The seen list after marking `ids`: only ids of the catalog's newest notes stay */
export function markSeen(catalog: readonly ReleaseNote[], seen: readonly string[], ids: readonly string[]): string[] {
  const recent = newestFirst(catalog).slice(0, SEEN_MAX).map((note) => note.id);
  const marked = new Set([...seen, ...ids]);
  return recent.filter((id) => marked.has(id));
}

export interface DialogSlide {
  noteId: string;
  area: ReleaseArea;
  /** Null when nobody named it */
  version: string | null;
  title: string;
  points: string[];
  body?: string;
  details?: string;
  art?: ArtId;
  image?: string;
  alt?: string;
}

/** A slide in the reader's language; drafts may have empty points */
export const slideFor = ({ id, area, version }: Pick<ReleaseNote, 'id' | 'area' | 'version'>, slide: ReleaseSlide, locale: Locale): DialogSlide => ({
  noteId: id,
  area,
  version,
  title: slide.title[locale],
  points: slide.points.map((point) => point[locale]).filter(Boolean),
  ...(slide.body ? { body: slide.body[locale] } : {}),
  ...(slide.details?.[locale] ? { details: slide.details[locale] } : {}),
  ...(slide.art ? { art: slide.art } : {}),
  ...(slide.image ? { image: imageFor(slide.image, locale), alt: slide.alt?.[locale] } : {}),
});

export interface ReleaseDialog {
  slides: DialogSlide[];
  /** Further notes that didn't fit, listed on the last slide */
  more: DialogSlide[];
}

/**
 * The dialog for notes in the reader's language: highlights first (newest
 * first within each group), whole notes only, at most `DIALOG_SLIDES_MAX`
 * slides; the slides of notes that don't fit go into `more`.
 */
export function releaseDialog(notes: readonly ReleaseNote[], locale: Locale): ReleaseDialog {
  const ordered = [...newestFirst(notes).filter((note) => note.highlight), ...newestFirst(notes).filter((note) => !note.highlight)];
  const slides: DialogSlide[] = [];
  const more: DialogSlide[] = [];
  for (const note of ordered) {
    const fits = slides.length === 0 || slides.length + note.slides.length <= DIALOG_SLIDES_MAX;
    (fits ? slides : more).push(...note.slides.map((slide) => slideFor(note, slide, locale)));
  }
  return { slides, more };
}
