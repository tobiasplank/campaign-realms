/**
 * Campaign content references of a character (plan section 7.9, decision 20).
 *
 * In a campaign, the build names campaign content as `campaign:<id>@<rev>`;
 * the sheet keeps, per lineage, the content's kind and name in every
 * language (`references`), never its texts or values.
 *
 * When the character leaves the campaign or is duplicated, every campaign
 * reference is reduced to `former:<lineageId>` at its place in the build.
 * The sheet still shows the name ("from a previous campaign"), derived values
 * of that choice are missing and the character counts as incomplete. In a
 * campaign that has content of the same lineage (a copy), the reference can
 * point to it again once the player confirms.
 */
import { parseContentRef, type ContentKind, type LocalizedText } from '../../srd/content.ts';
import type { RulesContent } from './content.ts';
import { TRAINING_REF_KINDS, type CharacterBuild, type ExtraTraining } from './types.ts';

export const FORMER_PREFIX = 'former:';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Kinds a build can reference */
const REFERENCE_KINDS: readonly ContentKind[] = ['class', 'subclass', 'species', 'background', 'feat', 'spell', 'item', 'language'];

export interface CharacterReference {
  kind: ContentKind;
  /** Name in every language the content had */
  name: LocalizedText;
  /** Current content id while the character is in the campaign; dropped on reduction */
  contentId?: string;
}

/** lineageId -> what the build named */
export type CharacterReferences = Record<string, CharacterReference>;

export const MAX_REFERENCES = 200;

export const formerRef = (lineageId: string): string => `${FORMER_PREFIX}${lineageId}`;

/** Lineage of a `former:` reference, or null */
export function formerLineage(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith(FORMER_PREFIX)) return null;
  const lineage = value.slice(FORMER_PREFIX.length);
  return UUID.test(lineage) ? lineage : null;
}

export const isFormerRef = (value: unknown): value is string => formerLineage(value) !== null;

/** Applies `map` to every reference of a build (class, background, species, picks, purchases, added proficiencies) */
function mapRefs(build: CharacterBuild, map: (value: string) => string | null): CharacterBuild {
  const one = (value: string | null) => (value === null ? null : map(value));
  const choices: CharacterBuild['choices'] = {};
  for (const [id, picks] of Object.entries(build.choices)) {
    const next = picks.map((pick) => map(pick)).filter((pick): pick is string => pick !== null);
    if (next.length > 0) choices[id] = next;
  }
  const multiclass = build.multiclass?.flatMap((entry) => {
    const ref = map(entry.class);
    return ref ? [{ ...entry, class: ref }] : [];
  });
  // A class that can't be mapped leaves the order inconsistent; it then falls back to the default order
  const levelOrder = build.levelOrder?.flatMap((ref) => {
    const next = map(ref);
    return next ? [next] : [];
  });
  return {
    ...build,
    class: one(build.class),
    ...(multiclass ? { multiclass } : {}),
    ...(levelOrder && levelOrder.length > 0 ? { levelOrder } : {}),
    background: one(build.background),
    species: one(build.species),
    choices,
    purchases: build.purchases.flatMap((entry) => {
      const item = map(entry.item);
      return item ? [{ ...entry, item }] : [];
    }),
    ...(build.training ? { training: mapTraining(build.training, map) } : {}),
  };
}

/** The proficiencies a Dungeon Master added with every reference mapped */
export const mapTraining = (training: ExtraTraining, map: (value: string) => string | null): ExtraTraining =>
  // Words of the rules (skills, armor, ...) are no references and stay
  ({ ...training, ...Object.fromEntries(TRAINING_REF_KINDS.flatMap((kind) => (training[kind] ? [[kind, [...new Set(training[kind].flatMap((ref) => map(ref) ?? []))]]] : []))) });

/** Every reference string in a build */
export function buildRefs(build: CharacterBuild): string[] {
  const refs: string[] = [];
  mapRefs(build, (value) => {
    refs.push(value);
    return value;
  });
  return refs;
}

/**
 * The references a sheet should store for `build`: kind, name and lineage of
 * every campaign entry it names (from `content`), plus the entries of former
 * references the build still contains.
 */
export function collectReferences(build: CharacterBuild, content: RulesContent, previous: CharacterReferences = {}): CharacterReferences {
  const result: CharacterReferences = {};
  for (const value of buildRefs(build)) {
    const lineage = formerLineage(value);
    if (lineage) {
      if (previous[lineage]) result[lineage] = { kind: previous[lineage].kind, name: previous[lineage].name };
      continue;
    }
    const ref = parseContentRef(value);
    if (ref?.source !== 'campaign') continue;
    for (const kind of REFERENCE_KINDS) {
      const entry = content.get(kind, value);
      if (!entry) continue;
      const lineageId = entry.lineageId && UUID.test(entry.lineageId) ? entry.lineageId : ref.contentId;
      result[lineageId] = { kind, name: entry.name, contentId: ref.contentId };
      break;
    }
    // Not in the content: keep what an earlier save knew
    if (!Object.values(result).some((entry) => entry.contentId === ref.contentId)) {
      const known = Object.entries(previous).find(([, entry]) => entry.contentId === ref.contentId);
      if (known) result[known[0]] = known[1];
    }
  }
  return result;
}

/**
 * Leaving a campaign or duplicating (plan section 7.9): every campaign
 * reference becomes `former:<lineageId>`; the references keep kind and name
 * only. A reference without a known lineage uses its content id as lineage.
 */
export function reduceReferences(build: CharacterBuild, references: CharacterReferences = {}): { build: CharacterBuild; references: CharacterReferences } {
  const byContentId = new Map(Object.entries(references).flatMap(([lineage, entry]) => (entry.contentId ? [[entry.contentId, lineage] as const] : [])));
  const kept: CharacterReferences = {};
  const reduced = mapRefs(build, (value) => {
    const lineage = formerLineage(value);
    if (lineage) {
      if (references[lineage]) kept[lineage] = { kind: references[lineage].kind, name: references[lineage].name };
      return value;
    }
    const ref = parseContentRef(value);
    if (ref?.source !== 'campaign') return value;
    const lineageId = byContentId.get(ref.contentId) ?? ref.contentId;
    const known = references[lineageId];
    if (known) kept[lineageId] = { kind: known.kind, name: known.name };
    return formerRef(lineageId);
  });
  return { build: reduced, references: kept };
}

/**
 * In a campaign: former references whose lineage the character may use
 * again point to that content. Returns the build unchanged when nothing
 * matches; the caller shows the change and the player confirms it by saving.
 */
export function relinkFormerRefs(build: CharacterBuild, content: RulesContent): { build: CharacterBuild; relinked: number } {
  const byLineage = new Map<string, string>();
  for (const kind of REFERENCE_KINDS) {
    for (const entry of content.list(kind)) if (entry.lineageId) byLineage.set(entry.lineageId, entry.ref);
  }
  let relinked = 0;
  const next = mapRefs(build, (value) => {
    const lineage = formerLineage(value);
    const target = lineage ? byLineage.get(lineage) : undefined;
    if (!target) return value;
    relinked += 1;
    return target;
  });
  return { build: relinked > 0 ? next : build, relinked };
}
