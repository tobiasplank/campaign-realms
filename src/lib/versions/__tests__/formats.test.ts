/**
 * What members have stored stays readable (plan
 * 20261221_plan_next_stage/01_versioning.md, section 7; `[CODE-5]`): today's
 * parsers read every example in `fixtures/`. The examples hold invented
 * content only and are never changed or removed, only added.
 */
import { verifyOriginSignature, type Signer } from '../../crypto/formerMembers';
import { signerWire } from '../../crypto/signerWire';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_CONTENT_KINDS, type CampaignContentKind } from '../../../types/database.types';
import versionHistory from '../../../data/version-history.json';
import { parseAdvancementRequest } from '../../campaign/advancements';
import { parseChatPayload } from '../../campaign/chat';
import { parseInventoryChange } from '../../campaign/inventory';
import { parseLogDetails } from '../../campaign/logs';
import { parseRollMessage } from '../../campaign/rollStream';
import { parseLabel } from '../../campaign/tradePapers';
import { ALL_CONTENT } from '../../campaignContent/__tests__/allKinds';
import { parseContentPayload } from '../../campaignContent/registry';
import { parseCatalogIndex } from '../../catalog/model';
import { parseSectionValue } from '../../characters/client';
import { CHARACTER_SECTIONS, type CharacterSectionName } from '../../crypto/characterSections';
import { parseUsedPasswords } from '../../crypto/usedPasswords';
import { parseHybridPrivateKeys, parseVaultEnvelope } from '../../crypto/vaultWire';
import { parseEventBody } from '../../encounters/events';
import { parseRepairAnswerBody, parseRepairOfferBody } from '../../items/repairOffers';
import { parseRestGains } from '../../rests/gains';
import { parseRestPlan } from '../../rests/plan';
import { parseCockpitNotes, parseJournalPrivate } from '../../journal/entry';
import { parsePiece } from '../../maps/drawing/pieces';
import { boardJson, parseBoard } from '../../maps/figures/board';
import { copyJson, moveJson, parseCopy, parseMove } from '../../maps/figures/copy';
import { fogJson, parseFog } from '../../maps/fog/state';
import { parseMapView, viewJson } from '../../maps/fog/view';
import { parseNpcStatBlockPlay, parseNpcStatBlockSheet } from '../../npcs/statBlock';
import { openPlayRequest, sealPlayRequest, type PlayRequestBody } from '../../play/requests';
import { parseNoteContent } from '../../releases/notes';
import { editPayload, parseCharacterEdit } from '../../characters/edits';
import { parseDmProposal, parsePlayerAnswers } from '../../rules/srd521/proposals';
import { isObject, isText } from '../../validate';
import { FORMAT_KINDS, FORMATS, type FormatId } from '../formats';
import { parseVersionHistory } from '../history';
import { ownerOf } from '../parts';
import { formatVersion } from '../version';

const FIXTURES = new URL('./fixtures/', import.meta.url);
const CHANGES = new URL('../../../../changes/', import.meta.url);

interface Example {
  name: string;
  value: Record<string, unknown>;
  /** What an older shape becomes; without it the parser returns the value as it is */
  reads?: Record<string, unknown>;
}

function examplesOf(format: string): Example[] {
  const list: unknown = JSON.parse(readFileSync(new URL(`${format}.json`, FIXTURES), 'utf8'));
  if (!Array.isArray(list)) throw new Error(`${format}: not a list`);
  return list.map((item: unknown) => {
    if (!isObject(item) || !isText(item.name, 200) || !isObject(item.value) || (item.reads !== undefined && !isObject(item.reads))) throw new Error(`${format}: not an example`);
    return { name: item.name, value: item.value, ...(item.reads ? { reads: item.reads } : {}) };
  });
}

type Parser = (value: unknown) => unknown;

const content = (kind: CampaignContentKind): Parser => (value) => {
  const result = parseContentPayload(ALL_CONTENT, kind, value);
  return result.ok ? result.value.payload : null;
};
const section = (name: CharacterSectionName): Parser => (value) => parseSectionValue(name, value);

/** Play requests are checked where they are opened, so they take the whole way */
async function playRequest(value: unknown): Promise<unknown> {
  const body = value as PlayRequestBody;
  const key = new Uint8Array(32).fill(7);
  const sealed = await sealPlayRequest(key, 'character', 1, 'request', body);
  return openPlayRequest(key, 'character', 1, { id: 'request', kind: body.kind, keyVersion: 1, ...sealed, senderId: 'sender', createdAt: '' }, body.at);
}

const PARSERS: Record<Exclude<FormatId, CampaignContentKind | `character_${CharacterSectionName}`>, Parser> = {
  encounter_event: (value) => wrapped(parseEventBody(value, 'all')),
  encounter_event_gm: (value) => wrapped(parseEventBody(value, 'gm')),
  npc_sheet: parseNpcStatBlockSheet,
  npc_play: parseNpcStatBlockPlay,
  character_proposal: parseDmProposal,
  proposal_answers: parsePlayerAnswers,
  character_edit: (value) => {
    const proven = parseCharacterEdit(value);
    return proven && editPayload(proven);
  },
  advancement_request: parseAdvancementRequest,
  play_request: playRequest,
  rest_plan: parseRestPlan,
  rest_gains: parseRestGains,
  repair_offer: parseRepairOfferBody,
  repair_answer: parseRepairAnswerBody,
  inventory_change: parseInventoryChange,
  trade_paper: (value) => { const look = parseLabel(value); return look && { v: 1, ...look }; },
  chat_message: parseChatPayload,
  roll_message: parseRollMessage,
  log_details: parseLogDetails,
  journal_private: parseJournalPrivate,
  cockpit_notes: parseCockpitNotes,
  catalog_index: parseCatalogIndex,
  // The vault row stores the envelope as text
  map_piece: parsePiece,
  // The parser unpacks the mask, `viewJson` packs it again
  map_fog: (value) => {
    const fog = parseFog(value);
    // Its mask is stored as text
    return fog && fogJson(fog);
  },
  // Counts stand in lists in the order of `sheets`
  map_figures: (value) => {
    const board = parseBoard(value);
    return board && boardJson(board, Object.keys(board.begun));
  },
  map_figures_seen: (value) => {
    const figures = parseCopy(value);
    return figures && copyJson(figures);
  },
  map_figure_move: (value) => {
    const move = parseMove(value);
    return move && moveJson(move);
  },
  map_view_state: (value) => {
    const view = parseMapView(value);
    return view && viewJson(view);
  },
  key_vault: (value) => parseVaultEnvelope(JSON.stringify(value)),
  vault_keys: parseHybridPrivateKeys,
  used_vault_passwords: parseUsedPasswords,
  former_confirmation: (value) => {
    let signer: Signer;
    try {
      signer = signerWire(value, '');
    } catch {
      return null;
    }
    if (!('origin' in signer)) return null;
    const { origin: { state, messageHash, signature, by }, row } = signer;
    if ((state !== 'confirmed' && state !== 'vouched') || !messageHash || !signature || !by?.signingKeys) return null;
    return verifyOriginSignature(row, state, messageHash, signature, by.signingKeys) ? signer : null;
  },
  release_note: (value) => parseNoteContent(value),
};

function wrapped(event: unknown): unknown {
  return event === null ? null : { v: 1, event };
}

const isKind = (format: string): format is CampaignContentKind => CAMPAIGN_CONTENT_KINDS.some((kind) => kind === format);

function parserOf(format: FormatId): Parser {
  if (isKind(format)) return content(format);
  const name = CHARACTER_SECTIONS.find((entry) => `character_${entry}` === format);
  if (name) return section(name);
  return PARSERS[format as keyof typeof PARSERS];
}

/** Everything a path reaches: `[]` for the entries of a list, `*` for the values of a map */
function reach(value: unknown, path: readonly string[]): unknown[] {
  if (path.length === 0) return [value];
  const [step, ...rest] = path;
  if (!isObject(value)) return [];
  if (step === '*') return Object.values(value).flatMap((entry) => reach(entry, rest));
  if (!step.endsWith('[]')) return Object.hasOwn(value, step) ? reach(value[step], rest) : [];
  const list = value[step.slice(0, -2)];
  return Array.isArray(list) ? list.flatMap((entry) => reach(entry, rest)) : [];
}

/** The objects that may hold the field, and its key */
function holders(format: FormatId, field: string, values: readonly unknown[]): { objects: Record<string, unknown>[]; key: string } {
  const path = field.split('.');
  const key = path.pop() ?? '';
  // Event fields begin with the event's type
  const kinds = FORMAT_KINDS[format];
  const events = kinds?.at === 'event.t';
  const from = events ? values.flatMap((value) => reach(value, ['event'])).filter((event) => isObject(event) && event.t === path[0]) : values;
  return { objects: from.flatMap((value) => reach(value, events ? path.slice(1) : path)).filter(isObject), key };
}

const formats = Object.keys(FORMATS) as FormatId[];
const history = parseVersionHistory(versionHistory) ?? [];

describe('list of formats', () => {
  it('names every content kind and every character section', () => {
    for (const kind of CAMPAIGN_CONTENT_KINDS) expect(formats).toContain(kind);
    for (const name of CHARACTER_SECTIONS) expect(formats).toContain(`character_${name}`);
  });

  it('has a file of examples for every format and no other', () => {
    expect(readdirSync(FIXTURES).sort()).toEqual(formats.map((format) => `${format}.json`).sort());
  });

  it.each(formats)('%s: part, file and last change exist', (format) => {
    const { part, file, writes, reads, changed } = FORMATS[format];
    expect(existsSync(new URL(`../../../../${file}`, import.meta.url))).toBe(true);
    expect(ownerOf(file)).toBe(part);
    if (writes !== null) expect(reads).toContain(writes);
    if ('version' in changed) expect(history.map(({ version }) => formatVersion(version))).toContain(changed.version);
    else expect([`${changed.entry}.json`, `archive/${changed.entry}.json`].some((path) => existsSync(new URL(path, CHANGES)))).toBe(true);
  });
});

describe.each(formats)('stored examples: %s', (format) => {
  const { writes, reads, optional, ignoresUnknown } = FORMATS[format];
  const examples = examplesOf(format);
  const parse = parserOf(format);
  const values = examples.map(({ value }) => value);

  it.each(examples)('reads $name', async ({ value, reads: becomes }) => {
    const parsed = await parse(value);
    expect(parsed).not.toBeNull();
    if (becomes) expect(parsed).toMatchObject(becomes);
    else expect(parsed).toEqual(value);
  });

  it('has an example of every version it reads and of every kind', () => {
    if (writes !== null) expect(new Set(values.map((value) => value.v ?? value.version))).toEqual(new Set(reads));
    const kinds = FORMAT_KINDS[format];
    if (kinds) expect(new Set(values.flatMap((value) => reach(value, kinds.at.split('.'))))).toEqual(new Set(Object.keys(kinds.kinds)));
  });

  it('has examples with and without every optional field', () => {
    const missing = Object.keys(optional).flatMap((field) => {
      const { objects, key } = holders(format, field, values);
      const having = objects.filter((object) => Object.hasOwn(object, key)).length;
      return [...(having === 0 ? [`no example with ${field}`] : []), ...(having === objects.length ? [`no example without ${field}`] : [])];
    });
    expect(missing).toEqual([]);
  });

  it('refuses a version it does not know, and unknown fields unless the list says otherwise', async () => {
    const [{ value }] = examples;
    if (writes !== null) expect(await parse({ ...value, ['v' in value ? 'v' : 'version']: writes + 1 })).toBeNull();
    const parsed = await parse({ ...value, fromTheFuture: true });
    if (ignoresUnknown) expect(parsed).not.toBeNull();
    else expect(parsed).toBeNull();
  });
});
