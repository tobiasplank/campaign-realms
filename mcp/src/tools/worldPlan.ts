/**
 * Saving in the world register for the assistant (places and organizations,
 * stage 4): several new or changed entries at once that name each other by
 * short keys. The whole plan is worked out and checked before the first
 * write. The assistant never touches what only DM roles know of an entry
 * every member reads (`rowLocked`): such a plan is refused and stays an
 * action in the app.
 */
import { AI_PROPERTY, aiArg, choice, flag, InputError, only, optionalId, text } from '../input';
import type { AiStage } from '../../../src/lib/campaignContent/aiMark';
import { uuidV7 } from '../../../src/lib/crypto/campaignContent';
import { isObject, isUuid, type PlainObject } from '../../../src/lib/validate';
import { WIKI_DOC_LIMITS, type WikiDoc } from '../../../src/lib/wiki/doc';
import { contentVisibility, HiddenLinksError, loadWorldNodes, matchesKind, nodeRows, saveWorldNode, type SaveWorldOptions, type WorldKind, type WorldNode, type WorldNodeInput } from '../../../src/lib/world';
import { loadWorldCharacters } from '../../../src/lib/world/characters';
import type { VisibilityOf } from '../../../src/lib/world/links';
import { WORLD_LIMITS, WORLD_TYPES, type WorldType } from '../../../src/lib/world/node';
import { followEntry } from '../../../src/lib/world/pairs';
import { canSaveLocked } from '../../../src/lib/world/saving';
import { hiddenRanks, mergeTies, NO_TIES, TIE_LIMITS, type Membership, type TieBearer, type WorldTies } from '../../../src/lib/world/ties';
import type { OpenCampaign } from '../session';
import { articleDoc, storeArticle } from './article';
import { originTag } from '../origin';
import { explain } from './context';

export const KEY_PATTERN = /^[a-z][a-z0-9_-]{0,39}$/;

/** Same name, ignoring case, accents and extra spaces */
export const sameName = (a: string, b: string): boolean => {
  const norm = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
  return norm(a) === norm(b);
};

type EntryKind = Exclude<WorldKind, 'any'>;
export const kindOf = (type: string): EntryKind => (matchesKind(type, 'place') ? 'place' : matchesKind(type, 'group') ? 'group' : 'person');

/** A node of the same name in the same kind (place, group or person), if any */
export const findDuplicate = (nodes: readonly WorldNode[], title: string, type: string): WorldNode | null => nodes.find((node) => matchesKind(node.payload.type, kindOf(type)) && sameName(node.payload.title, title)) ?? null;

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

export const WORLD_ARG_KEYS = ['id', 'title', 'type', 'parentId', 'places', 'seat', 'partOf', 'memberOf', 'ranks', 'summary', 'visibility', 'article', 'allowDuplicate', 'ai'] as const;

const REF = { type: 'string', description: 'A key of this call or an id from world_list.' } as const;

export const WORLD_PROPERTIES = {
  id: { type: 'string', description: 'Only to change an existing entry: its id. Then only the fields you give change; a list you give replaces the old one.' },
  title: { type: 'string', maxLength: WORLD_LIMITS.title, description: 'Needed for a new entry.' },
  type: { type: 'string', enum: [...WORLD_TYPES], description: 'Needed for a new entry.' },
  parentId: { ...REF, description: 'Places: the place it lies in (key or id). For organizations and persons use the fields below.' },
  places: { type: 'array', maxItems: TIE_LIMITS.places, items: REF, description: 'Organizations and persons: every place where they are.' },
  seat: { ...REF, description: 'Organizations: which of the places is its seat.' },
  partOf: { ...REF, description: 'Organizations: the organization above it.' },
  memberOf: {
    type: 'array',
    maxItems: TIE_LIMITS.member,
    items: { type: 'object', properties: { id: REF, rank: { type: 'string', maxLength: TIE_LIMITS.rank } }, required: ['id'], additionalProperties: false },
    description: 'Persons: the organizations they belong to, each with their rank there.',
  },
  ranks: { type: 'array', maxItems: TIE_LIMITS.ranks, items: { type: 'string', maxLength: TIE_LIMITS.rank }, description: 'Organizations: their ranks, highest first.' },
  summary: { type: 'string', maxLength: WORLD_LIMITS.summary, description: 'Short description, plain text.' },
  visibility: { type: 'string', enum: ['gm', 'party'], description: 'New entries only. gm: DM roles only (unknown to the players); party: every member. Default gm. A party entry can only name what every member reads.' },
  article: { type: 'string', maxLength: WIKI_DOC_LIMITS.text, description: 'Longer text in Markdown: becomes the codex article of the entry, read by the same members. Only for an entry without an article.' },
  allowDuplicate: { type: 'boolean', description: 'True only when this is really a different thing than the existing one of the same name.' },
  ...AI_PROPERTY,
} as const;

export interface WorldArgs {
  id: string | null;
  title?: string;
  type?: WorldType;
  /** Keys or ids; undefined: not named, null: none */
  parentId?: string | null;
  places?: string[];
  seat?: string | null;
  partOf?: string | null;
  memberOf?: { id: string; rank?: string }[];
  ranks?: string[];
  summary?: string;
  visibility?: 'gm' | 'party';
  article?: WikiDoc;
  allowDuplicate: boolean;
  /** Undefined: the caller's default stage */
  ai?: AiStage;
}

function ref(value: unknown, field: string): string {
  if (isUuid(value)) return value.toLowerCase();
  if (typeof value === 'string' && KEY_PATTERN.test(value)) return value;
  throw new InputError(`"${field}" must be a key of this call or an id from world_list.`);
}

function list<T>(input: PlainObject, field: string, max: number, read: (item: unknown) => T, nameOf: (item: T) => string): T[] {
  const value = input[field];
  if (!Array.isArray(value) || value.length > max) throw new InputError(`"${field}" must be a list of at most ${max}.`);
  const items = value.map(read);
  if (new Set(items.map(nameOf)).size < items.length) throw new InputError(`"${field}" names something twice.`);
  return items;
}

const rankArg = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > TIE_LIMITS.rank) throw new InputError(`"${field}" must have 1 to ${TIE_LIMITS.rank} characters.`);
  return value.trim();
};

const APP_ONLY = { secret: 'a membership only DMs know of is entered in the app, on the page "Places and people"' };

/** The arguments of one entry */
export function parseWorldArgs(input: PlainObject): WorldArgs {
  only(input, WORLD_ARG_KEYS, APP_ONLY);
  const has = (field: (typeof WORLD_ARG_KEYS)[number]) => input[field] !== undefined;
  const single = (field: 'parentId' | 'seat' | 'partOf') => (has(field) ? { [field]: input[field] === null ? null : ref(input[field], field) } : {});
  const id = optionalId(input, 'id');
  const args: WorldArgs = {
    id,
    ...(has('title') || !id ? { title: text(input, 'title', WORLD_LIMITS.title) } : {}),
    ...(has('type') || !id ? { type: choice(input, 'type', WORLD_TYPES) } : {}),
    ...single('parentId'),
    ...single('seat'),
    ...single('partOf'),
    ...(has('places') ? { places: list(input, 'places', TIE_LIMITS.places, (item) => ref(item, 'places'), (item) => item) } : {}),
    ...(has('ranks') ? { ranks: list(input, 'ranks', TIE_LIMITS.ranks, (item) => rankArg(item, 'ranks'), (item) => item) } : {}),
    ...(has('summary') ? { summary: text(input, 'summary', WORLD_LIMITS.summary, false) } : {}),
    ...(has('visibility') ? { visibility: choice(input, 'visibility', ['gm', 'party'] as const) } : {}),
    ...(has('article') ? { article: articleDoc(text(input, 'article', WIKI_DOC_LIMITS.text)) } : {}),
    allowDuplicate: flag(input, 'allowDuplicate'),
    ...(has('ai') ? { ai: aiArg(input) } : {}),
  };
  if (has('memberOf'))
    args.memberOf = list(
      input,
      'memberOf',
      TIE_LIMITS.member,
      (item) => {
        if (!isObject(item)) throw new InputError('Every entry of "memberOf" must be { "id": ..., "rank": ... }.');
        only(item, ['id', 'rank'], APP_ONLY);
        return { id: ref(item.id, 'memberOf'), ...(item.rank !== undefined ? { rank: rankArg(item.rank, 'rank') } : {}) };
      },
      (item) => item.id,
    );
  return args;
}

/** One entry of a call with the key others name it by */
export interface WorldItem {
  key: string | null;
  args: WorldArgs;
}

/** Reads a list of entries; what is wrong with single ones goes to `problems` */
export function parseWorldItems(items: readonly PlainObject[], problems: string[], where: (at: number) => string): WorldItem[] {
  const keys = new Set<string>();
  const parsed = items.flatMap(({ key = null, ...raw }, at): (WorldItem & { at: number })[] => {
    try {
      if (key !== null && (typeof key !== 'string' || !KEY_PATTERN.test(key))) throw new InputError('"key" must be a short lowercase key such as "mill" or "hanna-miller".');
      if (key !== null && keys.has(key)) throw new InputError(`the key "${key}" is used twice.`);
      if (key !== null) keys.add(key);
      return [{ key, args: parseWorldArgs(raw), at }];
    } catch (err) {
      problems.push(`${where(at)}: ${explain(err)}`);
      return [];
    }
  });
  // A key whose entry is wrong itself is known, so only the entry is named
  for (const { args, at } of parsed) {
    const named = [args.parentId, args.seat, args.partOf, ...(args.places ?? []), ...(args.memberOf ?? []).map(({ id }) => id)];
    const unknown = named.filter((name): name is string => typeof name === 'string' && !isUuid(name) && !keys.has(name));
    if (unknown.length) problems.push(`${where(at)}: unknown world keys ${[...new Set(unknown)].join(', ')}.`);
  }
  return parsed;
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

/** What the model tells the member when players would have to be kept from something */
export const HIDDEN_LINK_TEXT =
  'Nothing was written: every member reads this world entry, but it would name something for DM roles only (a place, an organization, a codex article), or change what only DM roles know of it. That is done in the app, on the page "Places and people". Otherwise use visibility gm for the entry, or name only what every member reads.';

/** The register as a plan starts from it */
export interface WorldState {
  nodes: readonly WorldNode[];
  /** Player characters, who may bear a rank like the persons of the register */
  characters: readonly TieBearer[];
  readers: VisibilityOf;
}

export async function loadWorldState(open: OpenCampaign): Promise<WorldState> {
  const [nodes, characters, readers] = await Promise.all([loadWorldNodes(open.summary.id, open.keys, open.identity), loadWorldCharacters(open.summary.id, open.keys, open.identity), contentVisibility(open.summary.id)]);
  return { nodes, characters: characters.map(({ ties }) => ({ visibility: 'party' as const, ties })), readers: (id) => readers.get(id) };
}

/** Who reads what may change while many entries are written: asked again whenever the last answer is this old */
const ASK_AGAIN_MS = 3_000;

/** Who reads what now; `known` says it for what this call makes itself and at the start */
export function askedReaders(open: OpenCampaign, known: VisibilityOf): () => Promise<VisibilityOf> {
  let at = Date.now();
  let now: Awaited<ReturnType<typeof contentVisibility>> | null = null;
  return async () => {
    if (Date.now() - at >= ASK_AGAIN_MS) {
      now = await contentVisibility(open.summary.id);
      at = Date.now();
    }
    return (id) => now?.get(id) ?? known(id);
  };
}

/** The entry without an article that does not exist any more, so it can get another one */
export const withoutLostArticle = <T extends WorldNode | null>(node: T, readers: VisibilityOf): T => {
  if (!node?.payload.wikiId || readers(node.payload.wikiId) !== undefined) return node;
  const none = { wikiId: null };
  return { ...node, payload: { ...node.payload, ...none }, ...(node.stored ? { stored: { ...node.stored, ...none } } : {}), ...(node.links ? { links: { ...node.links, ...none } } : {}) };
};

interface PlannedEntry {
  key: string | null;
  how: 'created' | 'changed' | 'reused';
  id: string;
  previous: WorldNode | null;
  /** Null for one that is only reused */
  input: Omit<WorldNodeInput, 'campaignId'> | null;
  optionsFor: (readers: VisibilityOf) => SaveWorldOptions;
  /** What the answer says beside what was done */
  notes: string[];
  article: { id: string; doc: WikiDoc } | null;
}

export interface WorldPlan {
  /** In the order they are written: what others name first */
  entries: PlannedEntry[];
  ids: Map<string, string>;
  /** The register as it will be */
  nodes: WorldNode[];
  readers: VisibilityOf;
  problems: string[];
  /** Writes it takes, articles included */
  writes: number;
}

const FIELDS_OF: Record<EntryKind, readonly (keyof WorldArgs)[]> = { place: ['parentId'], group: ['parentId', 'places', 'seat', 'partOf', 'ranks'], person: ['parentId', 'places', 'memberOf'] };
const KIND_WORDS: Record<EntryKind, string> = { place: 'a place', group: 'an organization', person: 'a person' };

/** What an entry belongs to after this call. What only DM roles know of an entry every member reads stays, named or not. */
function tiesAfter(args: WorldArgs, kind: EntryKind, previous: WorldNode | null, idOf: (name: string) => string): WorldTies {
  const before = previous?.ties ?? NO_TIES;
  const kept = previous?.visibility === 'party' ? mergeTies((previous.tieRows?.gm ?? []).map((row) => row.ties)) : NO_TIES;
  const places = args.places ? [...new Set([...args.places.map(idOf), ...kept.places])] : before.places;
  const seat = args.seat === undefined ? (previous ? before.seat : kind === 'group' && places.length === 1 ? places[0] : null) : args.seat && idOf(args.seat);
  const member = args.memberOf
    ? [
        ...args.memberOf.map((entry): Membership => {
          const old = before.member.find(({ id }) => id === idOf(entry.id));
          const rank = entry.rank ?? old?.rank;
          return { id: idOf(entry.id), ...(rank ? { rank } : {}), ...(old?.secret ? { secret: true } : {}) };
        }),
        ...kept.member.filter(({ id }) => !args.memberOf?.some((entry) => idOf(entry.id) === id)),
      ]
    : before.member;
  return {
    places: seat && !places.includes(seat) ? [...places, seat] : places,
    seat: seat && (args.seat || places.includes(seat)) ? seat : null,
    partOf: args.partOf === undefined ? before.partOf : args.partOf && idOf(args.partOf),
    member,
    ranks: args.ranks ?? before.ranks,
  };
}

/** What the call says about an entry it only reuses, and the entry does not: also what a call before it did not get to */
function unlike(args: WorldArgs, node: WorldNode, idOf: (name: string) => string): string[] {
  const { places, seat, partOf, member, ranks } = node.ties ?? NO_TIES;
  const isTied = kindOf(node.payload.type) !== 'place';
  const said = (name: string | null | undefined) => (name ? idOf(name) : null);
  const missing = [
    args.parentId && ![node.payload.parentId, partOf, ...places, ...member.map(({ id }) => id)].includes(said(args.parentId)) && 'parentId',
    isTied && args.places?.some((name) => !places.includes(idOf(name))) && 'places',
    isTied && args.seat && said(args.seat) !== seat && 'seat',
    isTied && args.partOf && said(args.partOf) !== partOf && 'partOf',
    isTied && args.memberOf?.some(({ id, rank }) => !member.some((entry) => entry.id === idOf(id) && (!rank || entry.rank === rank))) && 'memberOf',
    isTied && args.ranks?.some((rank) => !ranks.includes(rank)) && 'ranks',
    args.article && !node.payload.wikiId && 'article',
  ].filter(Boolean);
  return missing.length ? [`It does not have what this call gives in ${missing.join(', ')}. If it should, call world_save again with this "id" and these fields.`] : [];
}

/** A list that was given replaces the old one, but not what only DM roles know of an entry every member reads */
function keptNotes(args: WorldArgs, previous: WorldNode | null, idOf: (name: string) => string): string[] {
  if (previous?.visibility !== 'party') return [];
  const { places, member } = mergeTies((previous.tieRows?.gm ?? []).map((row) => row.ties));
  const kept = [
    args.places && places.some((id) => !args.places?.some((name) => idOf(name) === id)) && 'places',
    args.memberOf && member.some(({ id }) => !args.memberOf?.some((entry) => idOf(entry.id) === id)) && 'memberOf',
  ].filter(Boolean);
  return kept.length ? [`What only DM roles know of it in ${kept.join(' and ')} stayed; that is changed in the app.`] : [];
}

/** Works out what a call does; nothing of it is written while there are `problems` */
export function planWorld(items: readonly WorldItem[], { nodes: stored, characters, readers }: WorldState, canWriteArticles: boolean, stage: AiStage, where: (at: number) => string): WorldPlan {
  const nodes = new Map(stored.map((node) => [node.id, node]));
  const problems: string[] = [];
  const ids = new Map<string, string>();
  const readersOfPlan = new Map<string, 'gm' | 'party'>();
  const visibilityOf: VisibilityOf = (id) => readersOfPlan.get(id) ?? readers(id);

  // Who is meant, so that every name leads somewhere
  const meant = items.map(({ key, args }, at) => {
    const known = args.id ? nodes.get(args.id) : args.allowDuplicate || !args.title || !args.type ? null : findDuplicate([...nodes.values()], args.title, args.type);
    if (known === undefined) problems.push(`${where(at)}: the id is not in the world register. Use world_list.`);
    const id = known?.id ?? uuidV7();
    if (key) ids.set(key, id);
    if (!known && args.title && args.type) {
      const visibility = args.visibility ?? 'gm';
      readersOfPlan.set(id, visibility);
      nodes.set(id, { id, visibility, updatedAt: '', payload: { v: 1, title: args.title, type: args.type, parentId: null, summary: args.summary ?? '', wikiId: null } });
    }
    return { at, key, args, id, previous: known ?? null, how: args.id ? ('changed' as const) : known ? ('reused' as const) : ('created' as const) };
  });
  const idOf = (name: string) => ids.get(name) ?? name;

  /** Who bears a rank after this call decides whether members may read it; what stood apart from them stays apart */
  const isHiddenRank = (id: string, previous: WorldNode | null, now: VisibilityOf) => {
    const persons = (list: Iterable<WorldNode>) => [...list].map(({ id: person, visibility, ties }) => ({ visibility: now(person) ?? visibility, ties }));
    const after = hiddenRanks({ id, tieRows: previous?.tieRows }, [...persons(nodes.values()), ...characters]);
    const before = previous && hiddenRanks(previous, [...persons(stored), ...characters]);
    const apart = new Set((previous?.tieRows?.gm ?? []).flatMap((row) => row.ties.ranks));
    return (rank: string) => after(rank) || (apart.has(rank) && before?.(rank) === true);
  };

  const changed = new Set<string>();
  const entries = meant.map(({ at, key, args, id, previous: known, how }): PlannedEntry => {
    // Whoever gives an entry its text names an article: one that is gone does not stand in the way
    const previous = args.article ? withoutLostArticle(known, readers) : known;
    const reused: PlannedEntry = { key, how: 'reused', id, previous, input: null, optionsFor: () => ({}), notes: how === 'reused' && previous ? unlike(args, previous, idOf) : [], article: null };
    const say = (problem: string) => void problems.push(`${where(at)}: ${problem}`);
    const node = args.article ? withoutLostArticle(nodes.get(id) ?? null, visibilityOf) : nodes.get(id);
    if (how === 'reused' || !node) return reused;
    if (changed.has(id)) say('this entry is changed twice in one call.');
    changed.add(id);
    // Saving would vouch for the whole entry in the user's name (origin.ts)
    if (previous && originTag(...nodeRows(previous))) say('a former member wrote this entry, and no DM has confirmed it yet. Tell the user; a DM reads it in the app and chooses "Confirm entry" there.');
    const type = args.type ?? node.payload.type;
    const kind = kindOf(type);
    if (previous && kindOf(previous.payload.type) !== kind) say(`${KIND_WORDS[kindOf(previous.payload.type)]} can't become ${KIND_WORDS[kind]}.`);
    const visibility = node.visibility === 'party' ? 'party' : 'gm';
    if (previous && args.visibility && args.visibility !== visibility) say('who reads an existing entry is changed in the app.');
    const strange = (['parentId', 'places', 'seat', 'partOf', 'memberOf', 'ranks'] as const).filter((field) => args[field] !== undefined && !FIELDS_OF[kind].includes(field));
    if (strange.length) say(`${strange.join(', ')} is nothing ${KIND_WORDS[kind]} has.`);

    const target = (name: string | null | undefined, field: string, wanted: EntryKind) => {
      if (!name) return;
      const found = nodes.get(idOf(name));
      if (!found) say(`"${field}" is not in the world register. Use world_list.`);
      else if (!matchesKind(found.payload.type, wanted)) say(`"${field}" must name ${KIND_WORDS[wanted]}, "${found.payload.title}" is ${KIND_WORDS[kindOf(found.payload.type)]}.`);
      else if (found.id === id) say(`"${field}" names the entry itself.`);
    };
    // One field for everything: of an organization or person it says what its target is
    const given: WorldArgs = { ...args };
    if (kind !== 'place' && args.parentId) {
      const above = nodes.get(idOf(args.parentId));
      const field = above && kindOf(above.payload.type) === 'place' ? 'places' : kind === 'group' ? 'partOf' : 'memberOf';
      if (given[field] !== undefined) say(`give either parentId or ${field}.`);
      else if (field === 'places') given.places = [args.parentId];
      else if (field === 'partOf') given.partOf = args.parentId;
      else given.memberOf = [{ id: args.parentId }];
    }
    if (kind === 'place') target(args.parentId, 'parentId', 'place');
    for (const place of given.places ?? []) target(place, 'places', 'place');
    target(given.seat, 'seat', 'place');
    target(given.partOf, 'partOf', 'group');
    for (const entry of given.memberOf ?? []) target(entry.id, 'memberOf', 'group');

    const isTied = kind !== 'place' && (['places', 'seat', 'partOf', 'memberOf', 'ranks'] as const).some((field) => given[field] !== undefined);
    const ties = isTied ? tiesAfter(given, kind, previous, idOf) : undefined;
    if (ties && (ties.places.length > TIE_LIMITS.places || ties.member.length > TIE_LIMITS.member)) say(`at most ${TIE_LIMITS.places} places and ${TIE_LIMITS.member} organizations.`);
    if (ties && visibility === 'gm' && previous?.tieRows?.party.length) say('it was hidden from the players only just now, and an open page of a DM is still putting its memberships away. Try again in a minute.');
    if (args.article && !canWriteArticles) say('"article" needs the module "codex", which is switched off in this campaign.');
    if (args.article && node.payload.wikiId) say(`it already has the codex article ${node.payload.wikiId}; extend that one with codex_append.`);
    const article = args.article ? { id: uuidV7(), doc: args.article } : null;
    if (article) readersOfPlan.set(article.id, visibility);
    const input: PlannedEntry['input'] = {
      ...(previous ? {} : { id }),
      title: args.title ?? node.payload.title,
      type,
      parentId: kind === 'place' ? (args.parentId === undefined ? node.payload.parentId : args.parentId && idOf(args.parentId)) : node.payload.parentId,
      summary: args.summary ?? node.payload.summary,
      wikiId: article?.id ?? node.payload.wikiId,
      visibility,
      ...(ties ? { ties } : {}),
      ...(previous ? (args.ai ? { ai: args.ai } : {}) : { ai: args.ai ?? stage }),
    };
    nodes.set(id, { ...node, payload: { ...node.payload, title: input.title, type, parentId: input.parentId, summary: input.summary ?? '', wikiId: input.wikiId ?? null }, ...(ties ? { ties } : {}) });
    return { key, how, id, previous, input, optionsFor: (now) => ({ visibilityOf: now, isHiddenRank: isHiddenRank(id, previous, now) }), notes: keptNotes(given, previous, idOf), article };
  });

  // Only now every reader is known
  for (const [at, { previous, input, optionsFor }] of entries.entries()) {
    if (!input) continue;
    const options = optionsFor(visibilityOf);
    if (canSaveLocked({ campaignId: '', ...input }, previous, visibilityOf, options)) continue;
    const shown = new Set((previous?.tieRows?.party ?? []).flatMap((row) => row.ties.ranks));
    const secret = input.visibility === 'party' ? (meant[at].args.ranks ?? []).filter((rank) => !shown.has(rank) && options.isHiddenRank?.(rank)) : [];
    problems.push(`${where(meant[at].at)}: ${secret.length ? `every member would read ${secret.map((rank) => `"${rank}"`).join(', ')} in "ranks", but only somebody for DM roles holds that rank. Leave it out here; it is added in the app, on the page "Places and people".` : HIDDEN_LINK_TEXT}`);
  }
  const aboveOf = (id: string): string | null => {
    const node = nodes.get(id);
    return (node && (kindOf(node.payload.type) === 'place' ? node.payload.parentId : kindOf(node.payload.type) === 'group' ? node.ties?.partOf : null)) ?? null;
  };
  const depth = (id: string): number => {
    const seen = new Set<string>();
    for (let next: string | null = id; next; next = aboveOf(next)) {
      if (seen.has(next)) return Infinity;
      seen.add(next);
    }
    return seen.size;
  };
  for (const [at, { id, input }] of entries.entries()) if (input && depth(id) === Infinity) problems.push(`${where(meant[at].at)}: it would lie in itself or be part of itself.`);
  const rank = ({ id, input }: PlannedEntry) => (input ? { place: 0, group: 1000, person: 2000 }[kindOf(input.type)] + Math.min(depth(id), 999) : -1);
  return {
    entries: entries.toSorted((a, b) => rank(a) - rank(b)),
    ids,
    nodes: [...nodes.values()],
    readers: visibilityOf,
    problems,
    writes: entries.reduce((sum, { input, article }) => sum + (input ? 1 : 0) + (article ? 1 : 0), 0),
  };
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/** Every write of the assistant to the world register */
export async function saveNode(open: OpenCampaign, input: Omit<WorldNodeInput, 'campaignId'>, previous: WorldNode | null, options: SaveWorldOptions = {}): Promise<string> {
  try {
    return await saveWorldNode({ campaignId: open.summary.id, ...input }, previous, open.keys, open.identity, { ...options, rowLocked: true });
  } catch (err) {
    if (err instanceof HiddenLinksError) throw new Error(HIDDEN_LINK_TEXT, { cause: err });
    throw err;
  }
}

/** The article of an entry could not be stored: the entry names it no longer */
export async function dropArticle(open: OpenCampaign, nodeId: string): Promise<void> {
  const node = (await loadWorldNodes(open.summary.id, open.keys, open.identity)).find(({ id }) => id === nodeId);
  if (!node) return;
  const { title, type, parentId, summary } = node.payload;
  await saveNode(open, { title, type, parentId, summary, wikiId: null, visibility: node.visibility === 'party' ? 'party' : 'gm' }, node);
}

/** Said after a call that stopped halfway */
const REPEAT_TEXT = 'What is listed as written stays. Before repeating the call take "allowDuplicate" out of it, or that is made a second time.';

/**
 * An entry could not be stored whole: what stands of it now. A new one that
 * is there without what it belongs to gets that once more under the same id.
 */
async function repair(open: OpenCampaign, { how, id, input }: PlannedEntry, options: SaveWorldOptions): Promise<'whole' | 'partly' | 'missing' | 'unknown'> {
  const nodes = await loadWorldNodes(open.summary.id, open.keys, open.identity).catch(() => null);
  if (!nodes) return 'unknown';
  const found = nodes.find((node) => node.id === id);
  if (!found) return 'missing';
  try {
    if (how !== 'created' || !input) return 'partly';
    await saveNode(open, input, found, options);
    return 'whole';
  } catch {
    return 'partly';
  }
}

/** Carries out a plan without problems; tells whether every entry is there. Stops at the first entry that fails, since later ones may name it. */
export async function applyWorld(open: OpenCampaign, plan: WorldPlan, stage: AiStage, report: string[], failed: string[]): Promise<boolean> {
  const readersNow = askedReaders(open, plan.readers);
  for (const entry of plan.entries) {
    const { key, how, id, previous, input, optionsFor, notes, article } = entry;
    const name = `world ${key ?? ''}`.trim();
    const title = plan.nodes.find((node) => node.id === id)?.payload.title ?? '';
    const said = notes.map((note) => ` ${note}`).join('');
    if (!input) {
      report.push(`${name}: exists already, not changed: ${id} "${title}". Use this id; to change it, name it as "id".${said}`);
      continue;
    }
    let options: SaveWorldOptions;
    try {
      options = optionsFor(await readersNow());
    } catch (err) {
      // Without knowing who reads what now, nothing more is written
      failed.push(`${name} "${title}": it was ${how === 'created' ? 'not written' : 'not changed'}, since it could not be checked who reads what: ${explain(err)} Everything after it was not written either. ${REPEAT_TEXT}`);
      return false;
    }
    try {
      await saveNode(open, input, previous, options);
    } catch (err) {
      const isHidden = err instanceof Error && err.cause instanceof HiddenLinksError;
      const state = isHidden ? 'missing' : await repair(open, entry, options);
      if (state !== 'whole') {
        const what = {
          missing: how === 'created' ? 'it was not written.' : 'it was not changed.',
          partly: how === 'created' ? `it was created, but what it belongs to (places, organizations, ranks) may be missing. Complete it: call world_save with "id": "${id}" and all of its fields.` : `it may be changed only in part. Look at it in world_list, then give the change again with "id": "${id}".`,
          unknown: `whether it was written is not known. Look for ${id} in world_list before you repeat it.`,
        }[state];
        if (state !== 'missing') report.push(`${name}: ${id} "${title}" is not complete, see below.`);
        const why = isHidden ? 'Somebody has just changed who reads something it names. Look at world_list and plan it anew.' : explain(err);
        failed.push(`${name} ${id} "${title}": ${what} ${why} Everything after it was not written either. ${REPEAT_TEXT}`);
        return false;
      }
    }
    report.push(`${name}: ${how} ${id} "${title}" (${input.type}, ${input.visibility})${said}`);
    if (previous?.payload.wikiId && open.summary.modules.codex)
      try {
        if ((await followEntry(open.summary.id, previous, input, open.keys, open.identity)) === 'apart')
          report.push(`${name}: its codex article keeps its name and type, since members read it who don't know the entry. Tell the user; it is changed in the app.`);
      } catch (err) {
        failed.push(`${name}: its codex article keeps the old name: ${explain(err)}`);
      }
    if (!article) continue;
    try {
      await storeArticle(open, { id: article.id, title: input.title, type: input.type, summary: input.summary ?? '', doc: article.doc, visibility: input.visibility, ai: input.ai || stage });
      report.push(`${name}: codex article ${article.id}`);
    } catch (err) {
      failed.push(`${name}: its codex article was not written: ${explain(err)} The entry ${id} is there; give it the text with "id" and "article".`);
      await dropArticle(open, id).catch(() => undefined);
    }
  }
  return true;
}
