/**
 * Reusing content across campaigns (plan sections 7.3 and 7.7, phase 11c).
 * Pure planning; the catalog UI seals and stores the results.
 *
 * - Copying: only the creator copies, into campaigns where they hold a DM
 *   role. The insert policy of `campaign_content` enforces the role and that
 *   the new row is the copier's own; that the copier created the source is
 *   a client rule (`planCopy`), because the server can't compare
 *   ciphertexts. Bypassing it equals retyping what one can read. Campaign
 *   content the entry needs is reused when the target already has the same
 *   lineage, otherwise copied along. A commoner brings its DM part.
 * - Transferring corrections: the change between two versions of one copy
 *   becomes a field patch; each other copy takes fields that still hold the
 *   old value, and fields changed there on their own are conflicts.
 */
import { parseContentRef } from '../srd/content';
import { diffFields, flattenFields, isWearerField, sameValue, type FieldChange, type FieldPath, type FieldValue } from '../campaignContent/diff';
import { WEARER_KINDS } from '../items/wearers';
import { refKey } from '../rules/srd521/content';
import { isObject } from '../validate';
import type { CampaignContentKind, CampaignContentVisibility } from '../../types/database.types';
import type { CatalogRowKind } from './model';

// ---------------------------------------------------------------------------
// Campaign references
// ---------------------------------------------------------------------------

/** Ids of all campaign content a value refers to (`campaign:<id>@<revision>` anywhere inside) */
export function campaignRefIds(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    const ref = parseContentRef(value);
    if (ref?.source === 'campaign') into.add(ref.contentId);
  } else if (Array.isArray(value)) {
    for (const item of value) campaignRefIds(item, into);
  } else if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) campaignRefIds(item, into);
  }
  return into;
}

/** Replaces campaign references by the reference the map names for their id; others stay */
export function remapCampaignRefs<T>(value: T, map: ReadonlyMap<string, string>): T {
  if (typeof value === 'string') {
    const ref = parseContentRef(value);
    return (ref?.source === 'campaign' && map.has(ref.contentId) ? map.get(ref.contentId) : value) as T;
  }
  if (Array.isArray(value)) return value.map((item) => remapCampaignRefs(item, map)) as T;
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, remapCampaignRefs(item, map)])) as T;
  }
  return value;
}

/** What an entry needs elsewhere: its data without "Only for", which only names whom an item fits */
const neededBy = ({ wearers: _wearers, ...data }: Record<string, unknown>) => data;

/**
 * "Only for" of a copied item: species, classes and backgrounds the target
 * has too, under its references; the others go, and so do the named
 * characters, who belong to the campaign they play in.
 */
function wearersFor(data: Record<string, unknown>, refs: ReadonlyMap<string, string>): Record<string, unknown> {
  if (!isObject(data.wearers)) return data;
  const { characters: _characters, ...fields } = data.wearers;
  const known = (entry: unknown) => {
    const ref = isObject(entry) ? parseContentRef(entry.ref) : null;
    return ref?.source !== 'campaign' || refs.has(ref.contentId);
  };
  const kept = Object.entries(fields).flatMap(([key, list]) => {
    const rest = Array.isArray(list) ? list.filter(known) : [];
    return rest.length > 0 ? [[key, remapCampaignRefs(rest, refs)] as const] : [];
  });
  return { ...neededBy(data), ...(kept.length > 0 ? { wearers: Object.fromEntries(kept) } : {}) };
}

// ---------------------------------------------------------------------------
// Copying
// ---------------------------------------------------------------------------

export interface CopyRow {
  id: string;
  kind: CatalogRowKind;
  visibility: CampaignContentVisibility;
  creatorId: string | null;
  payload: { lineageId: string; name: Record<string, string>; data?: Record<string, unknown> } & Record<string, unknown>;
}

/** Content the target campaign already has */
export interface TargetRow {
  id: string;
  kind: CampaignContentKind;
  lineageId: string;
  revision: number;
}

export interface CopyStep {
  sourceId: string;
  newId: string;
  kind: CopyRow['kind'];
  visibility: CampaignContentVisibility;
  payload: CopyRow['payload'];
}

export type CopyPlan =
  | {
      ok: true;
      /** In saving order: what an entry needs comes first, a commoner's DM part after its profile */
      steps: CopyStep[];
      /** Dependencies the target already has (source id -> target reference) */
      reused: Map<string, string>;
      /** Names of items that said whom they fit and fit everybody in the target */
      unruled: string[];
      /** SRD variants among the copies (`srd:<kind>:<slug>` -> new id), for the target's manifest */
      variants: Record<string, string>;
    }
  | { ok: false; reason: 'already-there' | 'missing-dependency' | 'foreign-dependency'; names: string[] };

const isCommonerPart = (row: CopyRow, part: 'profile' | 'gm') => row.kind === 'commoner' && row.payload.data?.part === part;

export function planCopy(rootId: string, source: readonly CopyRow[], target: readonly TargetRow[], userId: string, newId: () => string): CopyPlan {
  const rows = new Map(source.map((row) => [row.id, row]));
  const root = rows.get(rootId);
  if (!root) return { ok: false, reason: 'missing-dependency', names: [] };
  if (target.some((row) => row.lineageId === root.payload.lineageId && row.kind === root.kind)) return { ok: false, reason: 'already-there', names: [] };

  const steps: CopyStep[] = [];
  const reused = new Map<string, string>();
  const planned = new Map<string, string>();
  const problems: { reason: 'missing-dependency' | 'foreign-dependency'; name: string }[] = [];
  const nameOf = (row: Pick<CopyRow, 'payload'>) => Object.values(row.payload.name).find(Boolean) ?? '';

  const visit = (id: string, isRoot: boolean) => {
    if (planned.has(id) || reused.has(id)) return;
    const row = rows.get(id);
    if (!row) {
      problems.push({ reason: 'missing-dependency', name: '' });
      return;
    }
    const existing = isRoot ? undefined : target.find((candidate) => candidate.lineageId === row.payload.lineageId && candidate.kind === row.kind);
    if (existing) {
      reused.set(id, `campaign:${existing.id}@${existing.revision}`);
      return;
    }
    if (row.creatorId !== userId) {
      problems.push({ reason: 'foreign-dependency', name: nameOf(row) });
      return;
    }
    planned.set(id, newId());
    for (const dependency of campaignRefIds(neededBy(row.payload.data ?? {}))) visit(dependency, false);
    steps.push({ sourceId: id, newId: planned.get(id) as string, kind: row.kind, visibility: row.visibility === 'selected' ? 'gm' : row.visibility, payload: row.payload });
    // The DM part of a commoner names its profile and travels with it
    if (isCommonerPart(row, 'profile')) {
      for (const part of source) {
        if (isCommonerPart(part, 'gm') && part.payload.data?.profile === id && part.creatorId === userId && !planned.has(part.id)) {
          planned.set(part.id, newId());
          for (const dependency of campaignRefIds(part.payload.data ?? {})) visit(dependency, false);
          steps.push({ sourceId: part.id, newId: planned.get(part.id) as string, kind: part.kind, visibility: part.visibility === 'selected' ? 'gm' : part.visibility, payload: part.payload });
        }
      }
    }
  };
  visit(rootId, true);

  if (problems.length > 0) {
    const reason = problems.some((problem) => problem.reason === 'foreign-dependency') ? 'foreign-dependency' : 'missing-dependency';
    return { ok: false, reason, names: [...new Set(problems.map((problem) => problem.name).filter(Boolean))] };
  }

  const refs = new Map(reused);
  for (const [sourceId, id] of planned) refs.set(sourceId, `campaign:${id}@1`);
  const known = new Map(refs);
  for (const row of source) {
    const there = known.has(row.id) ? undefined : target.find((candidate) => candidate.lineageId === row.payload.lineageId && candidate.kind === row.kind);
    if (there) known.set(row.id, `campaign:${there.id}@${there.revision}`);
  }
  const variants: Record<string, string> = {};
  const unruled: string[] = [];
  for (const step of steps) {
    const own = step.kind === 'item' && step.payload.data ? { ...step.payload, data: wearersFor(step.payload.data, known) } : step.payload;
    if (step.payload.data?.wearers && !own.data?.wearers) unruled.push(nameOf(step));
    let payload = remapCampaignRefs(own, refs);
    const profile = payload.data?.profile;
    if (isCommonerPart(step as unknown as CopyRow, 'gm') && typeof profile === 'string' && planned.has(profile)) {
      payload = { ...payload, data: { ...payload.data, profile: planned.get(profile) } };
    }
    step.payload = payload;
    if (step.payload.lineageId.startsWith('srd:')) variants[step.payload.lineageId] = step.newId;
  }
  return { ok: true, steps, reused, variants, unruled };
}

// ---------------------------------------------------------------------------
// Transferring corrections
// ---------------------------------------------------------------------------

export type FieldState = 'apply' | 'same' | 'conflict' | 'blocked';

export interface PlannedField {
  path: FieldPath;
  before: FieldValue | undefined;
  after: FieldValue | undefined;
  /** The field in the target copy */
  target: FieldValue | undefined;
  /**
   * apply: the target still holds the old value; same: it already holds the
   * new one; conflict: it was changed there on its own; blocked: the new
   * value names campaign content the target campaign doesn't have, or without
   * the field (`after` undefined) the item would fit everybody there.
   */
  state: FieldState;
}

/**
 * Plans the change from `before` to `after` (one copy's versions) for
 * `target` (another copy). Campaign references are first moved to the
 * target campaign with `refs` (source id -> target reference).
 */
export function planTransfer(before: unknown, after: unknown, target: unknown, refs: ReadonlyMap<string, string>, sourceIds: ReadonlySet<string>): PlannedField[] {
  const [from, to] = [remapCampaignRefs(before, refs), remapCampaignRefs(after, refs)];
  const changes = diffFields(from, to);
  const fields = flattenFields(target);
  const there = campaignRefIds([...refs.values()]);
  const planned = changes.flatMap((change): PlannedField[] => {
    if (isWearerField(change.path)) return planWearers(change, fields.get(change.path.join('/'))?.value, there);
    const current = fields.get(change.path.join('/'))?.value;
    const unresolved = [...campaignRefIds(change.after ?? null)].some((id) => sourceIds.has(id));
    const state: FieldState = sameValue(current, change.after) ? 'same' : unresolved ? 'blocked' : sameValue(current, change.before) ? 'apply' : 'conflict';
    return [{ ...change, target: current, state }];
  });
  return keepsRule(planned, to, target);
}

/** The fields of "Only for" that ask for something; the named characters are exceptions to them */
const WEARER_RULES = [...WEARER_KINDS, 'sizes'] as const;

const wearersIn = (value: unknown): Record<string, unknown> => (isObject(value) && isObject(value.data) && isObject(value.data.wearers) ? value.data.wearers : {});
/** Refers to campaign content the target campaign doesn't have */
const isMissing = (entry: unknown, there: ReadonlySet<string>): boolean => [...campaignRefIds(entry)].some((id) => !there.has(id));
/**
 * An item that still asks for something in the source never fits everybody
 * in the target: lists of "Only for" stay there when nothing else would be
 * left, because what replaces them is missing there or was changed there.
 */
function keepsRule(planned: PlannedField[], source: unknown, target: unknown): PlannedField[] {
  if (Object.keys(wearersIn(source)).length === 0) return planned;
  const there = wearersIn(target);
  const goes = ({ path, state, after }: PlannedField) => isWearerField(path) && after === undefined && (state === 'apply' || state === 'conflict');
  const stays = WEARER_RULES.some((rule) => {
    const field = planned.find(({ path }) => isWearerField(path) && path.at(-1) === rule);
    return field?.state === 'apply' ? field.after !== undefined : there[rule] !== undefined && !(field && goes(field));
  });
  return stays ? planned : planned.map((field) => (goes(field) ? { ...field, state: 'blocked' } : field));
}

/** References of a list of "Only for", whatever their revision, name or order */
const wearerKeys = (value: FieldValue | undefined): string => (Array.isArray(value) ? value.map((entry: unknown) => (isObject(entry) && typeof entry.ref === 'string' ? refKey(entry.ref) : String(entry))).sort().join(' ') : '');

/**
 * One list of "Only for" is one field. What the target campaign doesn't have
 * was left out when the item was copied, so it doesn't count as long as it
 * stays; a new entry the target lacks blocks the field, and so does a list
 * that would end up empty. The named characters belong to their campaign.
 */
function planWearers(change: FieldChange, target: FieldValue | undefined, there: ReadonlySet<string>): PlannedField[] {
  if (change.path.at(-1) === 'characters') return [];
  const missing = (entry: unknown) => isMissing(entry, there);
  const known = (value: FieldValue | undefined): FieldValue | undefined => {
    if (!Array.isArray(value)) return value;
    const rest = value.filter((entry: unknown) => !missing(entry));
    return rest.length > 0 ? rest : undefined;
  };
  const [before, after] = [known(change.before), known(change.after)];
  const lacking = (value: FieldValue | undefined) => (Array.isArray(value) ? value.filter(missing) : []);
  const former = wearerKeys(lacking(change.before)).split(' ');
  const blocked = lacking(change.after).some((entry) => !former.includes(wearerKeys([entry]))) || (change.after !== undefined && after === undefined);
  if (!blocked && wearerKeys(before) === wearerKeys(after)) return [];
  const state: FieldState = blocked ? 'blocked' : wearerKeys(target) === wearerKeys(after) ? 'same' : wearerKeys(target) === wearerKeys(before) ? 'apply' : 'conflict';
  return [{ path: change.path, before: blocked ? change.before : before, after: blocked ? change.after : after, target, state }];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function setAt(container: unknown, path: FieldPath, value: FieldValue | undefined): unknown {
  if (path.length === 0) return value;
  const [segment, ...rest] = path;
  if (segment.startsWith('#')) {
    const key = segment.slice(1);
    const list = Array.isArray(container) ? [...container] : [];
    const position = list.findIndex((item) => isRecord(item) && item.key === key);
    const current = position >= 0 ? list[position] : { key };
    // The key identifies the element: it goes with the element's last field, never on its own
    const item = rest.length === 1 && rest[0] === 'key' ? current : setAt(current, rest, value);
    // A keyed element left with nothing but its key is gone
    const empty = isRecord(item) && Object.keys(item).every((name) => name === 'key');
    if (position >= 0) {
      if (empty) list.splice(position, 1);
      else list[position] = item;
    } else if (!empty) list.push(item);
    return list;
  }
  if (/^\d+$/.test(segment)) {
    const list = Array.isArray(container) ? [...container] : [];
    const position = Number(segment);
    const item = setAt(list[position], rest, value);
    if (item === undefined && position === list.length - 1) list.pop();
    else if (position <= list.length) list[position] = item;
    return list;
  }
  const record = isRecord(container) ? { ...container } : {};
  const item = setAt(record[segment], rest, value);
  // "Only for" without a rule fits everybody, so its exceptions go too
  const unruled = segment === 'wearers' && rest.length > 0 && isRecord(item) && !WEARER_RULES.some((field) => item[field] !== undefined);
  if (item === undefined || unruled) delete record[segment];
  else record[segment] = item;
  return record;
}

/** Writes leaf values (undefined removes the field) into a copy of `target` */
export function applyFields<T>(target: T, fields: readonly { path: FieldPath; value: FieldValue | undefined }[]): T {
  let result: unknown = target;
  for (const field of fields) result = setAt(result, field.path, field.value);
  return result as T;
}

/** What a member decides about a field that was changed in the target too; without a decision it stays there as it is */
export type ConflictDecision = { kind: 'take' } | { kind: 'text'; value: string };

/** The values that are written: changes the target can take, and conflicts as they were decided */
export const decidedFields = (fields: readonly PlannedField[], decisionOf: (field: PlannedField) => ConflictDecision | undefined): { path: FieldPath; value: FieldValue | undefined }[] =>
  fields.flatMap((field) => {
    if (field.state === 'apply') return [{ path: field.path, value: field.after }];
    const decision = field.state === 'conflict' ? decisionOf(field) : undefined;
    if (!decision) return [];
    return [{ path: field.path, value: decision.kind === 'text' ? decision.value : field.after }];
  });
