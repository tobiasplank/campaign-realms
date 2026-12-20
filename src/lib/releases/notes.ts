/**
 * Release notes ("What's new", plan 20261219_plan_ui_feedback_round.md,
 * phase 7): the strict parser for the hand-kept note files in
 * src/data/releases/ and the pure rules for which notes a member sees.
 *
 * A note is one file per user-visible change, named `<YYYYMMDD>-<slug>.json`
 * and written in the pull request that builds the change (approach B), so a
 * deployment ships its notes with the code and no build step has to collect
 * them. Which notes an account has seen lives in its auth metadata
 * (`releases.seen`), so every device follows it.
 */
import { isArtId, type ArtId } from '../art';
import { isObject, isOneOf, isText, objectWith } from '../validate';
import type { Locale } from '../../i18n';

export const RELEASE_AUDIENCES = ['all', 'dm', 'player'] as const;
export type ReleaseAudience = (typeof RELEASE_AUDIENCES)[number];

/** File name without `.json`: the date the change was merged, then a slug */
export const RELEASE_ID = /^(\d{8})-[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Screenshots and pictures of a note live beside the public files */
const RELEASE_IMAGE = /^\/releases\/[a-z0-9-]+\/[a-z0-9-]+\.(?:webp|avif|png|jpg)$/;

export const SLIDES_PER_NOTE_MAX = 4;
/** Slides the dialog shows at once; further notes are listed by title */
export const DIALOG_SLIDES_MAX = 6;
/** Notes the account remembers as seen; older notes count as seen */
export const SEEN_MAX = 60;
const TITLE_MAX = 80;
const BODY_MAX = 600;

export type LocalizedText = Record<Locale, string>;

export interface ReleaseSlide {
  title: LocalizedText;
  body: LocalizedText;
  /** A default artwork (public/art) or a picture under /releases/ */
  art?: ArtId;
  image?: string;
  /** Required for `image`: what the picture shows */
  alt?: LocalizedText;
}

export interface ReleaseNote {
  id: string;
  audience: ReleaseAudience;
  /** Highlights come first when several notes wait */
  highlight: boolean;
  slides: ReleaseSlide[];
}

function parseText(value: unknown, max: number): LocalizedText | null {
  const fields = objectWith(value, ['en', 'de']);
  if (!fields || !isText(fields.en, max) || !isText(fields.de, max)) return null;
  return { en: fields.en.trim(), de: fields.de.trim() };
}

function parseSlide(value: unknown): ReleaseSlide | null {
  const fields = objectWith(value, ['title', 'body', 'art', 'image', 'alt']);
  if (!fields) return null;
  const title = parseText(fields.title, TITLE_MAX);
  const body = parseText(fields.body, BODY_MAX);
  if (!title || !body) return null;
  const slide: ReleaseSlide = { title, body };
  if ('art' in fields) {
    if (!isArtId(fields.art)) return null;
    slide.art = fields.art;
  }
  if ('image' in fields) {
    if (slide.art || typeof fields.image !== 'string' || !RELEASE_IMAGE.test(fields.image)) return null;
    const alt = parseText(fields.alt, TITLE_MAX * 2);
    if (!alt) return null;
    slide.image = fields.image;
    slide.alt = alt;
  } else if ('alt' in fields) return null;
  return slide;
}

/** One note file, or null on anything unexpected */
export function parseReleaseNote(id: string, value: unknown): ReleaseNote | null {
  if (!RELEASE_ID.test(id)) return null;
  const fields = objectWith(value, ['audience', 'highlight', 'slides']);
  if (!fields || !isOneOf(RELEASE_AUDIENCES, fields.audience) || typeof fields.highlight !== 'boolean') return null;
  if (!Array.isArray(fields.slides) || fields.slides.length < 1 || fields.slides.length > SLIDES_PER_NOTE_MAX) return null;
  const slides: ReleaseSlide[] = [];
  for (const raw of fields.slides) {
    const slide = parseSlide(raw);
    if (!slide) return null;
    slides.push(slide);
  }
  return { id, audience: fields.audience, highlight: fields.highlight, slides };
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
  title: string;
  body: string;
  art?: ArtId;
  image?: string;
  alt?: string;
}

export interface ReleaseDialog {
  slides: DialogSlide[];
  /** Titles of further notes that didn't fit */
  more: string[];
}

/**
 * The dialog for notes in the reader's language: highlights first (newest
 * first within each group), whole notes only, at most `DIALOG_SLIDES_MAX`
 * slides; notes that don't fit are listed by their first title.
 */
export function releaseDialog(notes: readonly ReleaseNote[], locale: Locale): ReleaseDialog {
  const ordered = [...newestFirst(notes).filter((note) => note.highlight), ...newestFirst(notes).filter((note) => !note.highlight)];
  const slides: DialogSlide[] = [];
  const more: string[] = [];
  for (const note of ordered) {
    if (slides.length > 0 && slides.length + note.slides.length > DIALOG_SLIDES_MAX) {
      more.push(note.slides[0].title[locale]);
      continue;
    }
    for (const slide of note.slides) {
      slides.push({
        noteId: note.id,
        title: slide.title[locale],
        body: slide.body[locale],
        ...(slide.art ? { art: slide.art } : {}),
        ...(slide.image ? { image: slide.image, alt: slide.alt?.[locale] } : {}),
      });
    }
  }
  return { slides, more };
}
