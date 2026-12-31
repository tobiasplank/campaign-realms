/**
 * NPC tools (plan 20261215_plan_claude_mcp_server.md): list and read the
 * campaign's NPCs, create one with name, role and story, and give it a copy
 * of an existing stat block, as "New NPC" and "Create stat block" in the
 * app, through the same functions (src/lib/npcs). DM roles write. A new NPC
 * is hidden from the players; revealing, assigning, changing and deleting
 * one stay in the app. A new NPC takes several writes: a cancelled call still
 * finishes it, and what a failure left unfinished the next call completes. The secrets of a story (a player's own, when an NPC
 * was a player character) are neither read nor written here.
 */
import type { Tool, ToolResult } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, choice, flag, InputError, objectArg, only, text } from '../input';
import type { Locale } from '../../../src/i18n';
import { npcPath } from '../../../src/lib/campaign/paths';
import { loadCampaignLibrary } from '../../../src/lib/campaignContent/library';
import { loadMonsterIndex } from '../../../src/lib/companions/creatures';
import { fetchNpcs, openNpcSection, openNpcSectionWith } from '../../../src/lib/npcs/client';
import { completeNpc, createNpcRow, npcCard, saveNpcSection, saveNpcStatBlock, setNpcCombat } from '../../../src/lib/npcs/saving';
import { emptyStatBlockPlay, parseNpcStatBlockPlay, parseNpcStatBlockSheet, type NpcStatBlockSheet } from '../../../src/lib/npcs/statBlock';
import { campaignCandidates, copiedStatBlock, srdCandidates, type Candidate } from '../../../src/lib/npcs/statBlockSources';
import type { NpcListResponse, NpcRecord } from '../../../src/lib/npcs/wire';
import { isCampaignDm } from '../../../src/lib/rbac';
import { newSectionHandle } from '../../../src/lib/characters/client';
import { SECTION_VERSION, STORY_FIELDS, type CharacterCardSection, type CharacterStorySection } from '../../../src/lib/rules/srd521/parse';
import { localize } from '../../../src/lib/srd/content';
import { ABILITIES } from '../../../src/lib/srd/vocabulary';
import { isUuid, type PlainObject } from '../../../src/lib/validate';
import { finishing } from '../cancel';
import type { OpenCampaign } from '../session';
import { explain, requireDm, type ToolContext } from './context';
import { sameName } from './worldPlan';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

/** As the app's form for a new NPC */
const NAME_MAX = 80;
const STORY_MAX = 4000;
/** The story without its secrets */
export const NPC_STORY_FIELDS = STORY_FIELDS.filter((field) => field !== 'secrets');
const SHOWN_MAX = 8;

const SECRETS_HINT = 'secrets of an NPC stay in the app; DM notes belong in planning (plan_write).';

interface OpenNpc {
  record: NpcRecord;
  /** null when the member can't open the card */
  name: string | null;
  role: string;
}

async function loadNpcs(open: OpenCampaign): Promise<{ list: NpcListResponse; npcs: OpenNpc[] }> {
  const list = await fetchNpcs(open.summary.id);
  const npcs = await Promise.all(
    list.records.map(async (record): Promise<OpenNpc> => {
      const card = await openNpcSection(record, 'card', list, open.keys, open.identity).catch(() => null);
      return card?.ok ? { record, name: card.value.name, role: card.value.classLabel } : { record, name: null, role: '' };
    }),
  );
  return { list, npcs };
}

const COMBAT: Record<NpcRecord['settings']['combat'], string> = { none: 'no combat values', build: 'class levels', statblock: 'stat block' };

/** What a member may know of: players hear nothing of an NPC whose card they can't open */
export const shownNpcs = (npcs: readonly OpenNpc[], dm: boolean): OpenNpc[] => npcs.filter((npc) => dm || npc.name !== null);

/** One NPC as the list shows it; how it fights only DM roles learn */
export function npcLine({ record, name, role }: OpenNpc, userId: string, dm: boolean): string {
  const { revealed, controllerId, combat } = record.settings;
  const facts = [role, record.status === 'draft' ? 'unfinished' : '', revealed ? 'known to the players' : 'hidden from the players', dm ? COMBAT[combat] : '', controllerId === userId ? 'assigned to this member' : controllerId ? 'assigned to a member' : ''];
  return `- ${record.id} ${name === null ? '(name not readable)' : `"${name}"`} (${facts.filter(Boolean).join(', ')})`;
}

/** Why a part is not in the answer; without it the NPC would seem to have none */
const unread = (part: string, reason: 'missing' | 'damaged' | 'locked'): string =>
  reason === 'missing' ? `No ${part} is stored.` : `The ${part} exists but could not be ${reason === 'locked' ? 'opened with the keys at hand' : 'read'}. Do not treat it as empty; try again, or look in the app.`;

/** The values of a stat block and what it can do, without the rules texts */
export function statBlockText(sheet: NpcStatBlockSheet, lang: Locale): string {
  const { statBlock: block } = sheet;
  const abilities = ABILITIES.map((ability) => `${ability.toUpperCase()} ${block.abilities[ability].score}`).join(', ');
  const entries = Object.entries(block.sections).flatMap(([section, data]) => (data?.entries.length ? [`${section}: ${data.entries.map((entry) => localize(entry.name, lang)).join(', ')}`] : []));
  return [
    `Stat block "${localize(sheet.name, lang)}" (copied from: ${sheet.source})`,
    `${localize(block.typeLine, lang)}; Challenge Rating ${block.challengeRating}`,
    `Armor Class ${block.armorClass}, Hit Points ${block.hitPoints.average} (${block.hitPoints.formula}), Speed ${localize(block.speedText, lang)}`,
    abilities,
    ...entries,
  ].join('\n');
}

/** The stat block somebody means: by key or id, by SRD slug, or by a name only one of them has */
export function findStatBlock(candidates: readonly Candidate[], wanted: string): Candidate {
  const key = wanted.toLowerCase();
  const byKey = candidates.find((candidate) => candidate.key === key || candidate.key === `srd:${key}` || (isUuid(key) && candidate.key.endsWith(`:${key}`)));
  if (byKey) return byKey;
  const found = candidates.filter((candidate) => candidate.names.some((name) => sameName(name, wanted)));
  if (found.length === 1) return found[0];
  if (found.length > 1) throw new InputError(`Nothing was written. More than one stat block is called that. Use one of these keys: ${found.slice(0, SHOWN_MAX).map((candidate) => candidate.key).join(', ')}.`);
  throw new InputError('Nothing was written. "statBlock" is neither an SRD monster this campaign keeps nor one of its own creatures. Find SRD monsters with srd_search and the campaign\'s creatures with homebrew_list; a new creature is drafted with homebrew_create.');
}

async function chooseStatBlock(open: OpenCampaign, wanted: string, record: NpcRecord | null, list: NpcListResponse): Promise<NpcStatBlockSheet> {
  const { summary, keys, identity } = open;
  const [library, index] = await Promise.all([loadCampaignLibrary(summary.id, keys, identity), loadMonsterIndex()]);
  if (index.length === 0) throw new Error('Nothing was written: the SRD monsters could not be loaded. Try again later.');
  const candidate = findStatBlock([...(await campaignCandidates(record, list, library, keys, identity, 'en')), ...srdCandidates(index, library, 'en')], wanted);
  // What it was copied from is noted only by the app: this server writes no DM notes of NPCs
  const given = await copiedStatBlock(candidate, crypto.randomUUID());
  if (!given) throw new Error('Nothing was written: this stat block can not be read.');
  return given.sheet;
}

/** The same values, whenever they were given */
const sameValues = (stored: NpcStatBlockSheet, sheet: NpcStatBlockSheet): boolean => JSON.stringify({ ...stored, assigned: undefined }) === JSON.stringify({ ...parseNpcStatBlockSheet(sheet), assigned: undefined });

/**
 * Stores the first stat block of an NPC, or adds what is missing where storing
 * the same one stopped before; what is stored is never written again (that is
 * the app's, `makesNpc` in runtime.ts). False when the NPC holds other values
 * that are switched off: those stay as they are.
 */
async function giveStatBlock({ summary, keys, identity }: OpenCampaign, npcId: string, sheet: NpcStatBlockSheet): Promise<boolean> {
  const list = await fetchNpcs(summary.id);
  const record = list.records.find((entry) => entry.id === npcId);
  if (!record) throw new Error('The NPC is gone.');
  if (!record.sections.sheet && !record.sections.state) {
    await saveNpcStatBlock(record, sheet, null, false, list, keys, identity);
    return true;
  }
  const stored = await openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity);
  if (!stored.ok || !sameValues(stored.value, sheet)) return false;
  const state = await openNpcSectionWith(record, 'state', parseNpcStatBlockPlay, list, keys, identity);
  if (!state.ok && state.reason !== 'missing') return false;
  if (!state.ok) await saveNpcSection(summary.id, npcId, 'state', emptyStatBlockPlay(), newSectionHandle(record.keyVersion), keys, identity);
  await setNpcCombat(record, 'statblock');
  return true;
}

/** Another window may be creating an NPC right now; after this time it no longer is */
const IN_PROGRESS_MS = 2 * 60_000;

/** NPCs a call of this server began and could not finish: nobody else works on them */
const startedHere = new Set<string>();

interface Unfinished {
  npc: OpenNpc;
  /** It carries the name of the new NPC; otherwise it never got one */
  named: boolean;
  /** Another window may still be writing it */
  busy: boolean;
}

/** The member's own draft a new attempt goes on with: one of this name, or else one that never got a name */
export function unfinishedNpc(npcs: readonly OpenNpc[], name: string, userId: string, now: number, ours: ReadonlySet<string> = startedHere): Unfinished | null {
  const drafts = npcs.filter(({ record }) => record.status === 'draft' && record.ownerId === userId && !record.settings.controllerId);
  const busy = ({ record }: OpenNpc) => !ours.has(record.id) && now - Date.parse(record.updatedAt) < IN_PROGRESS_MS;
  const same = drafts.find((npc) => npc.name !== null && sameName(npc.name, name));
  if (same) return { npc: same, named: true, busy: busy(same) };
  const nameless = drafts.find((npc) => Object.keys(npc.record.sections).length === 0 && !busy(npc));
  return nameless ? { npc: nameless, named: false, busy: false } : null;
}

/** What this call gives and a stored draft lacks or holds differently; the draft keeps its own, since stored texts are changed in the app */
export function keptParts(stored: { card: CharacterCardSection | null; story: CharacterStorySection | null }, given: { role: string; story: CharacterStorySection }): string[] {
  const part = (label: string, held: string | undefined, wanted: string) => (held === undefined || !wanted.trim() || held === wanted ? [] : [`${label} (${held.trim() ? 'holds another text' : 'is still empty'})`]);
  return [...part('role', stored.card?.classLabel, given.role), ...NPC_STORY_FIELDS.flatMap((field) => part(`story: ${field}`, stored.story?.fields[field], given.story.fields[field]))];
}

/** Writes what a new NPC, or a draft of one, still lacks and completes it. `kept`: what the draft holds otherwise than this call gives */
async function writeNpc(
  open: OpenCampaign,
  given: { name: string; role: string; story: CharacterStorySection },
  draft: OpenNpc | null,
  list: NpcListResponse,
  linkOf: (publicId: string) => string,
): Promise<{ id: string; publicId: string; kept: string[] }> {
  const { summary, keys, identity } = open;
  const row = draft?.record ?? (await createNpcRow(summary.id));
  startedHere.add(row.id);
  let missing = 'name, story';
  try {
    const card = draft ? await openNpcSection(draft.record, 'card', list, keys, identity) : null;
    if (card && !card.ok && card.reason !== 'missing') throw new Error('Its name can not be read.');
    if (!card?.ok) await saveNpcSection(summary.id, row.id, 'card', npcCard(given.name, given.role), newSectionHandle(row.keyVersion), keys, identity);
    missing = 'story';
    const story = draft ? await openNpcSection(draft.record, 'story', list, keys, identity) : null;
    if (story && !story.ok && story.reason !== 'missing') throw new Error('Its story can not be read.');
    if (!story?.ok) await saveNpcSection(summary.id, row.id, 'story', given.story, newSectionHandle(row.keyVersion), keys, identity);
    missing = 'last step that completes it';
    await completeNpc(summary.id, row.id);
    startedHere.delete(row.id);
    return { id: row.id, publicId: row.publicId, kept: keptParts({ card: card?.ok ? card.value : null, story: story?.ok ? story.value : null }, given) };
  } catch (err) {
    throw new Error(`The NPC ${row.id} was begun but is unfinished. Still missing: ${missing}; no stat block was stored. ${explain(err)} Call npc_create again with the same values: it finishes this NPC instead of creating another. ${linkOf(row.publicId)}`, { cause: err });
  }
}

/** One creation after the other, so two calls at once never take the same draft */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = turn.then(run, run);
  turn = next.catch(() => undefined);
  return next;
}

export function npcStory(input: PlainObject): CharacterStorySection {
  const given = input.story === undefined ? {} : objectArg(input, 'story');
  only(given, NPC_STORY_FIELDS, { secrets: SECRETS_HINT });
  return { version: SECTION_VERSION, fields: Object.fromEntries(STORY_FIELDS.map((field) => [field, field === 'secrets' ? '' : text(given, field, STORY_MAX, false)])) as CharacterStorySection['fields'] };
}

const npcId = (input: PlainObject): string => {
  const id = text(input, 'id', 36).toLowerCase();
  if (!isUuid(id)) throw new InputError('"id" must be an NPC id from npc_list.');
  return id;
};

const STAT_BLOCK = 'An SRD monster by name or slug ("Bandit Captain", "bandit-captain") or a creature of the campaign by name or id (homebrew_list). The NPC gets a copy of its own.';

export function npcTools({ session, origin }: ToolContext): Tool[] {
  const linkOf = (campaign: string, publicId: string) => `${origin}${npcPath(campaign, publicId)}`;

  async function create(open: OpenCampaign, campaign: string, given: { name: string; role: string; story: CharacterStorySection }, wanted: string, allowDuplicate: boolean): Promise<ToolResult> {
    const { list, npcs } = await loadNpcs(open);
    const unfinished = unfinishedNpc(npcs, given.name, open.identity.userId, Date.now());
    if (unfinished?.busy) return fail(`Nothing was written: an NPC of this name, ${unfinished.npc.record.id}, was begun moments ago and is not finished. Look with npc_list; if it is still unfinished in two minutes, call npc_create again and it is completed.`);
    const known = allowDuplicate || unfinished?.named ? undefined : npcs.find((npc) => npc.name !== null && sameName(npc.name, given.name));
    if (known) return { text: `Nothing was written: an NPC of this name exists already, ${known.record.id} (${COMBAT[known.record.settings.combat]}). Use this id, or allowDuplicate for another one.` };
    // Chosen first, so an unknown stat block leaves no NPC behind
    const sheet = wanted ? await chooseStatBlock(open, wanted, null, list) : null;
    // From the first write on the NPC gets finished, also when the user cancels the call
    return finishing(async () => {
      const created = await writeNpc(open, given, unfinished?.npc ?? null, list, (id) => linkOf(campaign, id));
      const link = linkOf(campaign, created.publicId);
      const kept = created.kept.length ? ` These texts of this call were not stored, because the earlier attempt had stored that part already: ${created.kept.join(', ')}. Tell the user, who adds them in the app.` : '';
      if (sheet) {
        try {
          if (!(await giveStatBlock(open, created.id, sheet))) throw new Error('It holds other combat values.');
        } catch (err) {
          return fail(`The NPC ${created.id} was created with name and story, but its stat block is not finished: ${explain(err)} Do not create the NPC again; call npc_statblock with the same stat block, it goes on from here.${kept} ${link}`);
        }
      }
      return { text: `${unfinished ? 'Finished the NPC an earlier attempt had begun,' : 'Created NPC'} ${created.id}${sheet ? ' with its stat block' : ''}, hidden from the players.${kept} Revealing, assigning, a portrait and changes are done in the app: ${link}` };
    });
  }

  return [
    {
      name: 'npc_list',
      title: 'List NPCs',
      description: 'Lists the campaign\'s NPCs the member may see, with id, name, role, whether the players know them, and whether they have combat values. Call it before npc_create.',
      readOnly: true,
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, query: { type: 'string', maxLength: 80, description: 'Words that must appear in name or role.' } }, required: ['campaign'], additionalProperties: false },
      async call(input) {
        only(input, ['campaign', 'query']);
        const publicId = campaignArg(input);
        const words = text(input, 'query', 80, false).toLowerCase().split(/\s+/).filter(Boolean);
        try {
          const open = await session.open(publicId);
          const { npcs } = await loadNpcs(open);
          const dm = isCampaignDm(open.summary.role);
          const known = shownNpcs(npcs, dm);
          const shown = known.filter(({ name, role }) => words.every((word) => `${name ?? ''} ${role}`.toLowerCase().includes(word)));
          return { text: shown.length ? shown.map((npc) => npcLine(npc, open.identity.userId, dm)).join('\n') : words.length && known.length ? 'No matching NPCs.' : 'No NPCs yet.' };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'npc_read',
      title: 'Read an NPC',
      description: 'Reads one NPC as far as the member may: name, role, story and a summary of the stat block (the rules texts of an SRD monster come from srd_entry). DM roles read every NPC, players only what the DM revealed or assigned to them. Secrets of the story are not read out.',
      readOnly: true,
      inputSchema: {
        type: 'object',
        properties: { ...CAMPAIGN_PROPERTY, id: { type: 'string', description: 'NPC id from npc_list.' }, language: { type: 'string', enum: ['en', 'de'], description: 'Language of rules names. Default en.' } },
        required: ['campaign', 'id'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'id', 'language']);
        const publicId = campaignArg(input);
        const id = npcId(input);
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        try {
          const open = await session.open(publicId);
          const { list, npcs } = await loadNpcs(open);
          const dm = isCampaignDm(open.summary.role);
          const npc = shownNpcs(npcs, dm).find((entry) => entry.record.id === id);
          if (!npc) return fail('No NPC with this id that the member may see. Use npc_list.');
          const { record } = npc;
          const [story, block] = await Promise.all([
            openNpcSection(record, 'story', list, open.keys, open.identity),
            record.settings.combat === 'statblock' ? openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, open.keys, open.identity) : null,
          ]);
          const parts = [npcLine(npc, open.identity.userId, dm).slice(2)];
          if (story.ok) {
            const { fields } = story.value;
            parts.push(...NPC_STORY_FIELDS.filter((field) => fields[field].trim()).map((field) => `## ${field}\n${fields[field]}`));
            if (fields.secrets.trim() && dm) parts.push('This NPC also has secrets; they are read only in the app.');
            if (NPC_STORY_FIELDS.every((field) => !fields[field].trim())) parts.push('The story is empty.');
          } else if (dm || record.settings.controllerId === open.identity.userId) parts.push(unread('story', story.reason));
          if (block?.ok) parts.push(statBlockText(block.value, lang));
          else if (block && dm) parts.push(unread('stat block', block.reason));
          if (dm && record.settings.combat === 'build') parts.push('This NPC has a character sheet with class levels; open it in the app.');
          parts.push(`Open in the app: ${linkOf(publicId, record.publicId)}`);
          return { text: parts.join('\n\n') };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'npc_create',
      title: 'Create an NPC',
      description: 'DM roles: creates an NPC with name, role and story and, with "statBlock", a copy of an existing stat block for fights. It is hidden from the players until a DM reveals it in the app. If an NPC of the same name exists, returns that one instead, unless allowDuplicate is true; one an earlier call left unfinished is completed. Story and names come from the user\'s material. An NPC is a figure with a page of its own and values; a person that texts only mention belongs in the world register (world_save).',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          name: { type: 'string', maxLength: NAME_MAX },
          role: { type: 'string', maxLength: NAME_MAX, description: 'What they are, e.g. "Innkeeper" or "Captain of the guard". Players read it with the name once the NPC is revealed, so nothing secret.' },
          story: { type: 'object', description: 'Plain text per field, in the member\'s language. Only DM roles read it, and a member the NPC is assigned to.', properties: Object.fromEntries(NPC_STORY_FIELDS.map((field) => [field, { type: 'string', maxLength: STORY_MAX }])), additionalProperties: false },
          statBlock: { type: 'string', maxLength: 120, description: STAT_BLOCK },
          allowDuplicate: { type: 'boolean' },
        },
        required: ['campaign', 'name'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'name', 'role', 'story', 'statBlock', 'allowDuplicate'], { secrets: SECRETS_HINT, revealed: 'a DM reveals an NPC in the app.' });
        const publicId = campaignArg(input);
        const name = text(input, 'name', NAME_MAX);
        const role = text(input, 'role', NAME_MAX, false);
        const story = npcStory(input);
        const wanted = text(input, 'statBlock', 120, false);
        const allowDuplicate = flag(input, 'allowDuplicate');
        try {
          const open = await session.open(publicId);
          requireDm(open);
          return await inTurn(() => create(open, publicId, { name, role, story }, wanted, allowDuplicate));
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'npc_statblock',
      title: 'Give an NPC a stat block',
      description: 'DM roles: gives an NPC without combat values a copy of an existing stat block. An NPC that has a stat block or class levels already is changed in the app.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, id: { type: 'string', description: 'NPC id from npc_list.' }, statBlock: { type: 'string', maxLength: 120, description: STAT_BLOCK } }, required: ['campaign', 'id', 'statBlock'], additionalProperties: false },
      async call(input) {
        only(input, ['campaign', 'id', 'statBlock']);
        const publicId = campaignArg(input);
        const id = npcId(input);
        const wanted = text(input, 'statBlock', 120);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          const list = await fetchNpcs(open.summary.id);
          const record = list.records.find((entry) => entry.id === id);
          if (!record) return fail('No NPC with this id. Use npc_list.');
          const link = linkOf(publicId, record.publicId);
          if (record.status === 'draft') return fail('Nothing was written: this NPC is unfinished. Call npc_create with its name; it finishes the NPC and takes the stat block too.');
          if (record.settings.combat !== 'none') return fail(`Nothing was written: this NPC has combat values already. They are changed in the app: ${link}`);
          // The member who plays the NPC would need the new keys, which only the app hands out
          if (record.settings.controllerId && record.settings.canPlay) return fail(`Nothing was written: a member plays this NPC, so its stat block is created in the app: ${link}`);
          const sheet = await chooseStatBlock(open, wanted, record, list);
          if (!(await finishing(() => giveStatBlock(open, id, sheet)))) return fail(`Nothing was written: this NPC holds other combat values that are switched off. They are changed in the app: ${link}`);
          return { text: `The NPC has its stat block now. Changes are made in the app: ${link}` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
