/**
 * Wiki entries of the codex (phase P3, plan 20261211_plan_campaign_dashboard_modules
 * section 4): the encrypted payload of campaign content of kind 'wiki', its
 * strict parser and the catalog of types, statuses and relations.
 *
 * Connections live inside the entry, so each reader builds the graph from
 * the entries they can open:
 * - `locatedIn`: geography (a city lies in a duchy),
 * - `partOf` with an optional rank: organization (a guard troop under the city watch),
 * - `memberOf`: factions a person or group belongs to,
 * - `relations`: directed relations with a kind or a free label.
 */
import { cleanVeilHint, emptyWikiDoc, isAudienceKey, parseWikiDoc, type WikiDoc, type WikiVeil } from './doc';
import { parseWikiImage, WIKI_IMAGE_LIMITS, type WikiImage } from './images';
import { isObject, UUID } from '../validate';
import { readAiMark, type AiMarked } from '../campaignContent/aiMark';

export const WIKI_PAYLOAD_VERSION = 1;

/** Default catalog of entry types (plan section 4) */
export const WIKI_TYPES = [
  'person',
  'creature',
  'organization',
  'military',
  'authority',
  'tribe',
  'plane',
  'planet',
  'continent',
  'region',
  'kingdom',
  'duchy',
  'city',
  'village',
  'street',
  'cave',
  'outpost',
  'building',
  'item',
  'event',
  'lore',
  // Encyclopedia (phase E)
  'monster',
  'spell',
  'people',
  'deity',
  'history',
] as const;
export type WikiType = (typeof WIKI_TYPES)[number];

/** Types shown in the encyclopedia view (phase E): general knowledge rather than single places or persons */
export const ENCYCLOPEDIA_TYPES: readonly WikiType[] = ['monster', 'spell', 'item', 'people', 'deity', 'history', 'lore'];

/** Where the original text goes relative to the DM's own text */
export const WIKI_SOURCE_MODES = ['after', 'before', 'replace'] as const;
export type WikiSourceMode = (typeof WIKI_SOURCE_MODES)[number];

/**
 * Original of an encyclopedia entry (phase E): an SRD entry
 * (`srd:<monster|spell|item|species>:<slug>`) or a campaign entry
 * (`campaign:<content id>`). Its description is shown live, never copied, so
 * corrections of the original arrive; `mode` places it after the DM's text
 * (the original first), before it, or replaces it with the DM's text.
 * `taken`: the DM took an SRD original's text over as their own; the entry
 * keeps the reference only for the CC-BY notice (audit WP-07, F-A9b-10).
 */
export interface WikiOriginRef {
  ref: string;
  mode: WikiSourceMode;
  taken?: true;
}

const ORIGIN_REF = /^(?:srd:(?:monster|spell|item|species):[a-z0-9]+(?:-[a-z0-9]+)*|campaign:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function parseWikiOrigin(value: unknown): WikiOriginRef | null {
  if (!isObject(value)) return null;
  const record = value;
  if (!Object.keys(record).every((key) => key === 'ref' || key === 'mode' || key === 'taken')) return null;
  if (typeof record.ref !== 'string' || record.ref.length > 120 || !ORIGIN_REF.test(record.ref)) return null;
  if (!(WIKI_SOURCE_MODES as readonly unknown[]).includes(record.mode)) return null;
  if (record.taken !== undefined && (record.taken !== true || !record.ref.startsWith('srd:'))) return null;
  return { ref: record.ref, mode: record.mode as WikiSourceMode, ...(record.taken ? { taken: true as const } : {}) };
}

/** Types shown in the geography view */
export const PLACE_TYPES: ReadonlySet<string> = new Set<WikiType>(['plane', 'planet', 'continent', 'region', 'kingdom', 'duchy', 'city', 'village', 'street', 'cave', 'outpost', 'building']);
/** Whose first picture is a portrait and stands beside the summary */
export const PORTRAIT_TYPES: ReadonlySet<string> = new Set<WikiType>(['person', 'creature', 'monster', 'deity']);
/** Types shown in the organization view */
export const GROUP_TYPES: ReadonlySet<string> = new Set<WikiType>(['organization', 'military', 'authority', 'tribe']);

export const WIKI_STATUSES = ['alive', 'dead', 'missing', 'unmet', 'destroyed'] as const;
export type WikiStatus = (typeof WIKI_STATUSES)[number];

export const WIKI_RELATIONS = ['allied', 'friendly', 'neutral', 'suspicious', 'hostile', 'loves', 'hates', 'custom'] as const;
export type WikiRelationKind = (typeof WIKI_RELATIONS)[number];

export const WIKI_LIMITS = { title: 200, label: 80, summary: 1_000, aliases: 12, memberOf: 32, relations: 64 } as const;

export interface WikiRelation {
  /** campaign_content id of the other entry */
  id: string;
  kind: WikiRelationKind;
  /** Free label for `custom`, optional otherwise ("sworn enemy") */
  label?: string;
  /**
   * Secret relation (phase P4): who knows of it. Only in the editor and the
   * merged view; stored in a fragment for that audience, never in the entry.
   */
  audience?: string;
}

/** Where a secret image sits in the gallery: its fragment, audience and veil (merged views only) */
export interface WikiImageSecret {
  fid: string;
  audience: string;
  veil: WikiVeil;
  /** Text on the veil (tip or riddle) */
  hint?: string;
}

/** A slot of the gallery: an image, or the veil of a secret image */
export type WikiGallerySlot = { kind: 'image'; image: WikiImage; secret?: WikiImageSecret } | { kind: 'veil'; id: string; hint?: string };

export interface WikiLinks {
  locatedIn?: string;
  partOf?: { id: string; rank?: string };
  memberOf?: string[];
  relations?: WikiRelation[];
}

export interface WikiPayload {
  v: typeof WIKI_PAYLOAD_VERSION;
  lineageId: string;
  title: string;
  /** A catalog type, or 'custom' with `typeLabel` */
  type: WikiType | 'custom';
  typeLabel?: string;
  /** A catalog status, 'custom' with `statusLabel`, or absent */
  status?: WikiStatus | 'custom';
  statusLabel?: string;
  /** Rank or title within the entry's organization ("Captain") */
  rank?: string;
  /** Short text under the title and in lists */
  summary?: string;
  /** Other names the search finds ("The Grey Lady") */
  aliases?: string[];
  links: WikiLinks;
  doc: WikiDoc;
  /**
   * Who reads an entry with visibility 'selected' (phase P4): an audience key
   * of parties and characters. The DM's browser keeps the row's recipients
   * in line with it.
   */
  audience?: string;
  /** Images shown above the text (phase P4) */
  gallery?: WikiGallerySlot[];
  /** Encyclopedia entries: the original shown live (phase E) */
  source?: WikiOriginRef;
  /** Created through the assistant (`aiMark.ts`) */
  ai?: AiMarked['ai'];
}

const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const isLabel = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max && value === value.trim();
const includes = <T extends string>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value);

const PAYLOAD_KEYS = ['v', 'lineageId', 'title', 'type', 'typeLabel', 'status', 'statusLabel', 'rank', 'summary', 'aliases', 'links', 'doc', 'audience', 'gallery', 'source', 'ai'];

export function newWikiPayload(lineageId: string, title = ''): WikiPayload {
  return { v: WIKI_PAYLOAD_VERSION, lineageId, title, type: 'lore', links: {}, doc: emptyWikiDoc() };
}

function parseGallery(value: unknown): WikiGallerySlot[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > WIKI_IMAGE_LIMITS.gallery) return null;
  const slots: WikiGallerySlot[] = [];
  for (const slot of value) {
    if (!isObject(slot)) return null;
    if (slot.kind === 'image' && Object.keys(slot).every((key) => key === 'kind' || key === 'image')) {
      const image = parseWikiImage(slot.image);
      if (!image) return null;
      slots.push({ kind: 'image', image });
    } else if (slot.kind === 'veil' && Object.keys(slot).every((key) => key === 'kind' || key === 'id' || key === 'hint') && isId(slot.id)) {
      if (slot.hint !== undefined && cleanVeilHint(slot.hint) !== slot.hint) return null;
      const hint = slot.hint as string | undefined;
      slots.push({ kind: 'veil', id: slot.id.toLowerCase(), ...(hint ? { hint } : {}) });
    } else {
      return null;
    }
  }
  return slots;
}

/** Relations as stored: in an entry or in a fragment for their audience */
export function parseRelations(list: unknown): WikiRelation[] | null {
  if (!Array.isArray(list) || list.length === 0 || list.length > WIKI_LIMITS.relations) return null;
  const relations: WikiRelation[] = [];
  for (const relation of list) {
    if (!isObject(relation) || !isId(relation.id) || !includes(WIKI_RELATIONS, relation.kind)) return null;
    if (!Object.keys(relation).every((key) => ['id', 'kind', 'label'].includes(key))) return null;
    if (relation.label !== undefined && !isLabel(relation.label, WIKI_LIMITS.label)) return null;
    if (relation.kind === 'custom' && relation.label === undefined) return null;
    relations.push({ id: relation.id.toLowerCase(), kind: relation.kind, ...(relation.label !== undefined ? { label: relation.label as string } : {}) });
  }
  return relations;
}

function parseLinks(value: unknown): WikiLinks | null {
  if (!isObject(value) || !Object.keys(value).every((key) => ['locatedIn', 'partOf', 'memberOf', 'relations'].includes(key))) return null;
  const links: WikiLinks = {};
  if (value.locatedIn !== undefined) {
    if (!isId(value.locatedIn)) return null;
    links.locatedIn = value.locatedIn.toLowerCase();
  }
  if (value.partOf !== undefined) {
    const partOf = value.partOf;
    if (!isObject(partOf) || !isId(partOf.id) || !Object.keys(partOf).every((key) => key === 'id' || key === 'rank')) return null;
    if (partOf.rank !== undefined && !isLabel(partOf.rank, WIKI_LIMITS.label)) return null;
    links.partOf = { id: partOf.id.toLowerCase(), ...(partOf.rank !== undefined ? { rank: partOf.rank as string } : {}) };
  }
  if (value.memberOf !== undefined) {
    const list = value.memberOf;
    if (!Array.isArray(list) || list.length === 0 || list.length > WIKI_LIMITS.memberOf || !list.every(isId)) return null;
    const ids = list.map((id) => id.toLowerCase());
    if (new Set(ids).size !== ids.length) return null;
    links.memberOf = ids;
  }
  if (value.relations !== undefined) {
    const relations = parseRelations(value.relations);
    if (!relations) return null;
    links.relations = relations;
  }
  return links;
}

/** Strict parser of a decrypted wiki payload */
export function parseWikiPayload(value: unknown): WikiPayload | null {
  if (!isObject(value) || value.v !== WIKI_PAYLOAD_VERSION) return null;
  if (!Object.keys(value).every((key) => PAYLOAD_KEYS.includes(key))) return null;
  if (!isId(value.lineageId) || !isLabel(value.title, WIKI_LIMITS.title)) return null;
  if (value.type !== 'custom' && !includes(WIKI_TYPES, value.type)) return null;
  if ((value.type === 'custom') !== (value.typeLabel !== undefined)) return null;
  if (value.typeLabel !== undefined && !isLabel(value.typeLabel, WIKI_LIMITS.label)) return null;
  if (value.status !== undefined && value.status !== 'custom' && !includes(WIKI_STATUSES, value.status)) return null;
  if ((value.status === 'custom') !== (value.statusLabel !== undefined)) return null;
  if (value.statusLabel !== undefined && !isLabel(value.statusLabel, WIKI_LIMITS.label)) return null;
  if (value.rank !== undefined && !isLabel(value.rank, WIKI_LIMITS.label)) return null;
  if (value.summary !== undefined && !isLabel(value.summary, WIKI_LIMITS.summary)) return null;
  if (value.aliases !== undefined) {
    const aliases = value.aliases;
    if (!Array.isArray(aliases) || aliases.length === 0 || aliases.length > WIKI_LIMITS.aliases || !aliases.every((alias) => isLabel(alias, WIKI_LIMITS.title))) return null;
  }
  const links = parseLinks(value.links);
  const doc = parseWikiDoc(value.doc);
  if (!links || !doc) return null;
  const payload: WikiPayload = { v: WIKI_PAYLOAD_VERSION, lineageId: value.lineageId.toLowerCase(), title: value.title, type: value.type as WikiPayload['type'], links, doc };
  if (value.typeLabel !== undefined) payload.typeLabel = value.typeLabel;
  if (value.status !== undefined) payload.status = value.status as WikiPayload['status'];
  if (value.statusLabel !== undefined) payload.statusLabel = value.statusLabel;
  if (value.rank !== undefined) payload.rank = value.rank;
  if (value.summary !== undefined) payload.summary = value.summary;
  if (value.aliases !== undefined) payload.aliases = value.aliases as string[];
  if (value.audience !== undefined) {
    if (!isAudienceKey(value.audience) || value.audience === 'gm') return null;
    payload.audience = value.audience;
  }
  if (value.gallery !== undefined) {
    const gallery = parseGallery(value.gallery);
    if (!gallery) return null;
    payload.gallery = gallery;
  }
  if (value.source !== undefined) {
    const source = parseWikiOrigin(value.source);
    if (!source) return null;
    payload.source = source;
  }
  const mark = readAiMark(value.ai);
  if (!mark) return null;
  return { ...payload, ...mark };
}

/**
 * Cleans an edited payload before saving: trims labels, drops empty optional
 * fields, self references and duplicates. The result passes the parser when
 * the title is set.
 */
export function cleanWikiPayload(payload: WikiPayload, selfId: string): WikiPayload {
  const trim = (value: string | undefined, max: number) => {
    const text = (value ?? '').trim().slice(0, max).trim();
    return text ? text : undefined;
  };
  const other = (id: string | undefined) => (id && id !== selfId ? id : undefined);
  const result: WikiPayload = { v: WIKI_PAYLOAD_VERSION, lineageId: payload.lineageId, title: (trim(payload.title, WIKI_LIMITS.title) ?? ''), type: payload.type, links: {}, doc: payload.doc };
  const typeLabel = payload.type === 'custom' ? trim(payload.typeLabel, WIKI_LIMITS.label) : undefined;
  if (payload.type === 'custom') {
    if (typeLabel) result.typeLabel = typeLabel;
    else result.type = 'lore';
  }
  if (payload.status === 'custom') {
    const statusLabel = trim(payload.statusLabel, WIKI_LIMITS.label);
    if (statusLabel) {
      result.status = 'custom';
      result.statusLabel = statusLabel;
    }
  } else if (payload.status) {
    result.status = payload.status;
  }
  const rank = trim(payload.rank, WIKI_LIMITS.label);
  if (rank) result.rank = rank;
  const summary = trim(payload.summary, WIKI_LIMITS.summary);
  if (summary) result.summary = summary;
  const aliases = [...new Set((payload.aliases ?? []).map((alias) => trim(alias, WIKI_LIMITS.title)).filter((alias): alias is string => Boolean(alias)))].slice(0, WIKI_LIMITS.aliases);
  if (aliases.length > 0) result.aliases = aliases;

  const locatedIn = other(payload.links.locatedIn);
  if (locatedIn) result.links.locatedIn = locatedIn;
  const partOf = other(payload.links.partOf?.id);
  if (partOf) {
    const partRank = trim(payload.links.partOf?.rank, WIKI_LIMITS.label);
    result.links.partOf = { id: partOf, ...(partRank ? { rank: partRank } : {}) };
  }
  const memberOf = [...new Set((payload.links.memberOf ?? []).filter((id) => id !== selfId))].slice(0, WIKI_LIMITS.memberOf);
  if (memberOf.length > 0) result.links.memberOf = memberOf;
  const seen = new Set<string>();
  const relations: WikiRelation[] = [];
  for (const relation of payload.links.relations ?? []) {
    const label = trim(relation.label, WIKI_LIMITS.label);
    if (relation.id === selfId || (relation.kind === 'custom' && !label)) continue;
    const audience = relation.audience && isAudienceKey(relation.audience) ? relation.audience : undefined;
    const key = `${relation.id}|${relation.kind}|${label ?? ''}|${audience ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    relations.push({ id: relation.id, kind: relation.kind, ...(label ? { label } : {}), ...(audience ? { audience } : {}) });
  }
  if (relations.length > 0) result.links.relations = relations.slice(0, WIKI_LIMITS.relations);
  if (payload.audience && payload.audience !== 'gm') result.audience = payload.audience;
  if (payload.ai) result.ai = payload.ai;
  const gallery = (payload.gallery ?? []).slice(0, WIKI_IMAGE_LIMITS.gallery).map((slot) => {
    if (slot.kind !== 'image') return slot;
    const alt = slot.image.alt?.trim().slice(0, WIKI_IMAGE_LIMITS.alt);
    const image: WikiImage = { path: slot.image.path, key: slot.image.key, width: slot.image.width, height: slot.image.height, ...(alt ? { alt } : {}) };
    if (!slot.secret) return { kind: 'image' as const, image };
    const { hint: rawHint, ...secret } = slot.secret;
    const hint = secret.veil === 'veiled' ? cleanVeilHint(rawHint) : undefined;
    return { kind: 'image' as const, image, secret: { ...secret, ...(hint ? { hint } : {}) } };
  });
  if (gallery.length > 0) result.gallery = gallery;
  // Only encyclopedia types have an original (F-A9b-10); a taken-over SRD text keeps its reference for the notice
  const source = payload.source ? parseWikiOrigin(payload.source) : null;
  if (source && ((ENCYCLOPEDIA_TYPES as readonly string[]).includes(result.type) || source.taken)) result.source = source;
  return result;
}
