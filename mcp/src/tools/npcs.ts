/**
 * NPC tools (plan 20261215_plan_claude_mcp_server.md): list and read the
 * campaign's NPCs, create one with name, role and story, and give it a copy
 * of an existing stat block, as "New NPC" and "Create stat block" in the
 * app, through the same functions (src/lib/npcs). DM roles write. A new NPC
 * is hidden from the players; revealing, assigning, changing and deleting
 * one stay in the app. The secrets of a story (a player's own, when an NPC
 * was a player character) are neither read nor written here.
 */
import type { Tool, ToolResult } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, choice, flag, InputError, objectArg, only, text } from '../input';
import type { Locale } from '../../../src/i18n';
import { npcPath } from '../../../src/lib/campaign/paths';
import { loadCampaignLibrary } from '../../../src/lib/campaignContent/library';
import { loadMonsterIndex } from '../../../src/lib/companions/creatures';
import { createNpc, fetchNpcs, npcCard, openNpcSection, openNpcSectionWith, saveNpcStatBlock } from '../../../src/lib/npcs/client';
import { parseNpcStatBlockSheet, type NpcStatBlockSheet } from '../../../src/lib/npcs/statBlock';
import { campaignCandidates, copiedStatBlock, srdCandidates, type Candidate } from '../../../src/lib/npcs/statBlockSources';
import type { NpcListResponse, NpcRecord } from '../../../src/lib/npcs/wire';
import { isCampaignDm } from '../../../src/lib/rbac';
import { SECTION_VERSION, STORY_FIELDS, type CharacterStorySection } from '../../../src/lib/rules/srd521/parse';
import { localize } from '../../../src/lib/srd/content';
import { ABILITIES } from '../../../src/lib/srd/vocabulary';
import { isUuid, type PlainObject } from '../../../src/lib/validate';
import type { OpenCampaign } from '../session';
import { explain, requireDm, type ToolContext } from './context';
import { sameName } from './world';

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

/** One NPC as the list shows it */
export function npcLine({ record, name, role }: OpenNpc, userId: string): string {
  const { revealed, controllerId, combat } = record.settings;
  const facts = [role, revealed ? 'known to the players' : 'hidden from the players', COMBAT[combat], controllerId === userId ? 'assigned to this member' : controllerId ? 'assigned to a member' : ''];
  return `- ${record.id} ${name === null ? '(name not readable)' : `"${name}"`} (${facts.filter(Boolean).join(', ')})`;
}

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
  const sheet = await copiedStatBlock(candidate);
  if (!sheet) throw new Error('Nothing was written: this stat block can not be read.');
  return sheet;
}

/** Stores the first stat block of an NPC */
async function giveStatBlock(open: OpenCampaign, npcId: string, sheet: NpcStatBlockSheet): Promise<void> {
  const list = await fetchNpcs(open.summary.id);
  const record = list.records.find((entry) => entry.id === npcId);
  if (!record) throw new Error('The NPC is gone.');
  await saveNpcStatBlock(record, sheet, null, false, list, open.keys, open.identity);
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
          const shown = npcs.filter(({ name, role }) => words.every((word) => `${name ?? ''} ${role}`.toLowerCase().includes(word)));
          return { text: shown.length ? shown.map((npc) => npcLine(npc, open.identity.userId)).join('\n') : words.length && npcs.length ? 'No matching NPCs.' : 'No NPCs yet.' };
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
          const npc = npcs.find((entry) => entry.record.id === id);
          if (!npc) return fail('No NPC with this id that the member may see. Use npc_list.');
          const { record } = npc;
          const [story, block] = await Promise.all([
            openNpcSection(record, 'story', list, open.keys, open.identity),
            record.settings.combat === 'statblock' ? openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, open.keys, open.identity) : null,
          ]);
          const parts = [npcLine(npc, open.identity.userId).slice(2)];
          if (story.ok) {
            const { fields } = story.value;
            parts.push(...NPC_STORY_FIELDS.filter((field) => fields[field].trim()).map((field) => `## ${field}\n${fields[field]}`));
            if (fields.secrets.trim() && isCampaignDm(open.summary.role)) parts.push('This NPC also has secrets; they are read only in the app.');
          } else if (story.reason === 'damaged') parts.push('The story can not be read.');
          if (block?.ok) parts.push(statBlockText(block.value, lang));
          else if (block?.reason === 'damaged') parts.push('The stat block can not be read.');
          if (record.settings.combat === 'build') parts.push('This NPC has a character sheet with class levels; open it in the app.');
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
      description: 'DM roles: creates an NPC with name, role and story and, with "statBlock", a copy of an existing stat block for fights. It is hidden from the players until a DM reveals it in the app. If an NPC of the same name exists, returns that one instead, unless allowDuplicate is true. Story and names come from the user\'s material. An NPC is a figure with a page of its own and values; a person that texts only mention belongs in the world register (world_create).',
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
          const { list, npcs } = await loadNpcs(open);
          const known = allowDuplicate ? undefined : npcs.find((npc) => npc.name !== null && sameName(npc.name, name));
          if (known) return { text: `Nothing was written: an NPC of this name exists already, ${known.record.id} (${COMBAT[known.record.settings.combat]}). Use this id, or allowDuplicate for another one.` };
          // Chosen first, so an unknown stat block leaves no NPC behind
          const sheet = wanted ? await chooseStatBlock(open, wanted, null, list) : null;
          const created = await createNpc(open.summary.id, open.keys, open.identity, npcCard(name, role), story, false);
          const link = linkOf(publicId, created.publicId);
          if (sheet) {
            try {
              await giveStatBlock(open, created.id, sheet);
            } catch (err) {
              return fail(`The NPC ${created.id} was created, but its stat block was not stored: ${explain(err)} Do not create the NPC again; add the stat block with npc_statblock. ${link}`);
            }
          }
          return { text: `Created NPC ${created.id}${sheet ? ' with its stat block' : ''}, hidden from the players. Revealing, assigning, a portrait and changes are done in the app: ${link}` };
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
          if (record.settings.combat !== 'none' || record.sections.sheet || record.sections.state) return fail(`Nothing was written: this NPC has combat values already. They are changed in the app: ${link}`);
          // The member who plays the NPC would need the new keys, which only the app hands out
          if (record.settings.controllerId && record.settings.canPlay) return fail(`Nothing was written: a member plays this NPC, so its stat block is created in the app: ${link}`);
          await giveStatBlock(open, id, await chooseStatBlock(open, wanted, record, list));
          return { text: `The NPC has its stat block now. Changes are made in the app: ${link}` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
