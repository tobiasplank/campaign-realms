/**
 * The versions before change entries existed (plan
 * 20261221_plan_next_stage/01_versioning.md, section 5), worked out from the
 * repository and kept in src/data/version-history.json: milestones up to the
 * first deployment, afterwards every state that went online.
 */
import { isObject, isOneOf, isText, objectWith } from '../validate.ts';
import { PART_IDS, type PartId } from './parts.ts';
import { parseVersion, type Version } from './version.ts';

export interface HistoricVersion {
  version: Version;
  /** `YYYY-MM-DD` */
  date: string;
  commit: string;
  /** Whether this state was deployed; only those get a tag */
  online: boolean;
  title: { en: string; de: string };
  parts: Partial<Record<PartId, Version>>;
  /** States that went online: the title as short points, and the id of a default artwork for the versions page */
  points: { en: string; de: string }[];
  art: string | null;
}

const TITLE_MAX = 200;

function parseRow(value: unknown): HistoricVersion | null {
  const fields = objectWith(value, ['version', 'date', 'commit', 'online', 'title', 'parts', 'points', 'art']);
  const title = objectWith(fields?.title, ['en', 'de']);
  const version = parseVersion(fields?.version);
  if (!fields || !title || !version || !isObject(fields.parts) || typeof fields.online !== 'boolean') return null;
  if (typeof fields.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fields.date)) return null;
  if (typeof fields.commit !== 'string' || !/^[0-9a-f]{40}$/.test(fields.commit)) return null;
  if (!isText(title.en, TITLE_MAX) || !isText(title.de, TITLE_MAX)) return null;
  const parts: Partial<Record<PartId, Version>> = {};
  for (const [part, text] of Object.entries(fields.parts)) {
    const partVersion = parseVersion(text);
    if (!isOneOf(PART_IDS, part) || !partVersion) return null;
    parts[part] = partVersion;
  }
  const points = 'points' in fields ? fields.points : [];
  if (!Array.isArray(points)) return null;
  const texts = points.map((point) => {
    const text = objectWith(point, ['en', 'de']);
    return text && isText(text.en, TITLE_MAX) && isText(text.de, TITLE_MAX) ? { en: text.en, de: text.de } : null;
  });
  const art = 'art' in fields ? fields.art : null;
  if (!texts.every((text) => text !== null) || (art !== null && typeof art !== 'string')) return null;
  // The versions page shows every state that went online, with a picture
  if (fields.online && (texts.length === 0 || art === null)) return null;
  return { version, date: fields.date, commit: fields.commit, online: fields.online, title: { en: title.en, de: title.de }, parts, points: texts, art };
}

/** All rows, oldest first, or null when one doesn't parse */
export function parseVersionHistory(value: unknown): HistoricVersion[] | null {
  if (!Array.isArray(value)) return null;
  const rows = value.map(parseRow);
  return rows.every((row) => row !== null) ? rows : null;
}
