/**
 * Character sheet tools (plan 20261215_plan_claude_mcp_server.md, focus of
 * 2026-12-15: extend notes and character sheets quickly). The assistant
 * lists the member's own characters, reads a sheet with the values the
 * character page shows (the rules engine derives them; a character in a
 * campaign with the campaign's content, ledger and worn items through
 * `loadCharacterSheets`), and appends to the member's play notes or a story
 * field. DM roles read the characters shared with them in a campaign.
 *
 * A character in a campaign is read and written only through an opened
 * campaign (`Session.open`), so the assistant consent of every member
 * counts there too. Writes go through the section functions of the
 * character page (`openOwnSection`, `saveSection`); the sheet itself (the
 * part DM roles approve) is never changed.
 */
import type { Tool, ToolResult } from '../protocol';
import { choice, only, text } from '../input';
import { loadTranslations, type Locale } from '../../../src/i18n';
import { CharacterApiError, fetchCampaignCharacterLists, fetchOwnCharacter, fetchOwnCharacters, newSectionHandle, openOwnSection, saveSection, type SectionValues } from '../../../src/lib/characters/client';
import { openGrantedSection } from '../../../src/lib/characters/sharing';
import type { CampaignCharacterRecord, CharacterRecord } from '../../../src/lib/characters/wire';
import { loadCharacterSheets } from '../../../src/lib/encounters/initiative';
import { campaignPlaySheet } from '../../../src/lib/items/carried';
import { loadWizardSources } from '../../../src/lib/srd/wizardSources';
import { PLAY_NOTES_MAX, setPlayNotes, type CharacterPlayState } from '../../../src/lib/play/state';
import { LIMITS, STORY_FIELDS, type CharacterStorySection, type StoryField } from '../../../src/lib/rules/srd521/parse';
import type { RulesContent } from '../../../src/lib/rules/srd521/content';
import type { CharacterBuild, CharacterSheet } from '../../../src/lib/rules/srd521/types';
import { ABILITIES, SKILLS } from '../../../src/lib/srd/schema';
import { createRulesLabels, featureName, type RulesLabels } from '../../../src/components/character/labels';
import { characterEditPath } from '../../../src/lib/characters/paths';
import type { CampaignSummary, OpenCampaign } from '../session';
import { explain, type ToolContext } from './context';
import { srdContent } from './characters';

const fail = (message: string): ToolResult => ({ text: message, isError: true });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTE_MAX = 4000;
const NOTE_FIELDS = ['play', ...STORY_FIELDS] as const;
type NoteField = (typeof NOTE_FIELDS)[number];

/** What a sheet read shows; `own` parts (notes, story) only for the member's own characters */
export interface SheetView {
  name: string;
  classLabel: string;
  speciesLabel: string;
  build: CharacterBuild;
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  play: CharacterPlayState | null;
  own: { status: string; notes: string; story: CharacterStorySection | null; campaign: string | null } | null;
}

const list = (values: readonly string[]) => values.filter(Boolean).join(', ');

/** The sheet as Markdown for the model (pure, tested) */
export function sheetText(view: SheetView): string {
  const { sheet, labels, build, play } = view;
  const mod = labels.modifier;
  const lines: string[] = [`# ${view.name}`];
  lines.push(list([`Level ${sheet.level}`, view.classLabel, view.speciesLabel, labels.entry('background', build.background), build.alignment ?? '']));
  if (view.own) lines.push(list([`Status: ${view.own.status}`, view.own.campaign ? `campaign: ${view.own.campaign}` : 'in no campaign']));
  lines.push('', '## Abilities');
  for (const ability of ABILITIES) {
    const value = sheet.abilities[ability];
    lines.push(`- ${labels.ability(ability)} ${value.score} (${mod(value.modifier)}), save ${mod(value.save)}${value.saveProficient ? ' (proficient)' : ''}`);
  }
  const current = Math.max(0, sheet.hitPoints.max - (play?.damage ?? 0));
  lines.push(
    '',
    '## Combat',
    `- Armor Class ${sheet.armorClass.value}; hit points ${current} of ${sheet.hitPoints.max}${play?.tempHp ? ` (+${play.tempHp} temporary)` : ''}; hit dice ${sheet.hitPoints.dice.map((die) => `${die.count}d${die.die}`).join(' + ')}`,
    `- Proficiency bonus ${mod(sheet.proficiencyBonus)}; initiative ${mod(sheet.initiative)}; speed ${sheet.speed} ft; passive Perception ${sheet.passivePerception}${sheet.darkvision ? `; Darkvision ${sheet.darkvision} ft` : ''}`,
  );
  if (play) {
    const state = list([...(play.conditions ?? []), play.exhaustion ? `Exhaustion ${play.exhaustion}` : '', play.inspiration ? 'Heroic Inspiration' : '']);
    if (state) lines.push(`- Now: ${state}`);
  }
  const skills = SKILLS.filter((skill) => sheet.skills[skill].proficient).map((skill) => `${labels.skill(skill)} ${mod(sheet.skills[skill].bonus)}${sheet.skills[skill].expertise ? ' (expertise)' : ''}`);
  lines.push('', '## Proficiencies', `- Skills: ${list(skills) || 'none'}`);
  const languages = list(sheet.proficiencies.languages.map((ref) => labels.entry('language', ref)));
  if (languages) lines.push(`- Languages: ${languages}`);
  const tools = list(sheet.proficiencies.tools.map((ref) => labels.entry('item', ref)));
  if (tools) lines.push(`- Tools: ${tools}`);
  const features = [...new Set(sheet.features.map((feature) => featureName(feature, view.content, labels)))];
  if (features.length) lines.push('', '## Features', list(features));
  const feats = list(sheet.feats.map((ref) => labels.entry('feat', ref)));
  if (feats) lines.push(`Feats: ${feats}`);
  for (const casting of sheet.spellcastingClasses) {
    const spells = (refs: readonly string[]) => list(refs.map((ref) => labels.entry('spell', ref)));
    lines.push('', `## Spellcasting (${labels.entry('class', casting.class)})`, `- Save DC ${casting.saveDc}, spell attack ${mod(casting.attackBonus)}, slots ${casting.spellSlots.map((count, index) => (count ? `${count}x level ${index + 1}` : '')).filter(Boolean).join(', ') || 'none'}`);
    const cantrips = spells([...casting.knownCantrips, ...casting.featureCantrips]);
    if (cantrips) lines.push(`- Cantrips: ${cantrips}`);
    const prepared = spells([...casting.preparedList, ...casting.alwaysPrepared]);
    if (prepared) lines.push(`- Prepared: ${prepared}`);
  }
  if (view.own) {
    if (view.own.notes.trim()) lines.push('', '## Sheet notes', view.own.notes.trim());
    if (play?.notes?.trim()) lines.push('', '## Play notes', play.notes.trim());
    const story = view.own.story;
    if (story) for (const field of STORY_FIELDS) if (story.fields[field].trim()) lines.push('', `## Story: ${field}`, story.fields[field].trim());
  }
  return lines.join('\n');
}

/** Appends a paragraph to a text, or null when the result would be too long */
export function appendNote(current: string, addition: string, max: number): string | null {
  const next = current.trim() ? `${current.replace(/\s+$/, '')}\n\n${addition.trim()}` : addition.trim();
  return next.length > max ? null : next;
}

let sourcesCache: ReturnType<typeof loadWizardSources> | null = null;
const srdSources = () => (sourcesCache ??= loadWizardSources().catch((err: unknown) => {
  sourcesCache = null;
  throw err;
}));

export function sheetTools({ session, origin }: ToolContext): Tool[] {
  /** The campaign of an own character, opened (consent checked), or null outside campaigns */
  const campaignOf = async (record: CharacterRecord): Promise<{ summary: CampaignSummary; open: OpenCampaign } | null> => {
    if (!record.campaignId) return null;
    const summary = (await session.campaigns()).find((campaign) => campaign.id === record.campaignId);
    if (!summary) throw new Error('The character belongs to a campaign the member is no longer part of.');
    return { summary, open: await session.open(summary.publicId) };
  };

  const ownRecord = async (id: string): Promise<CharacterRecord | null> => (await fetchOwnCharacters()).find((record) => record.id === id) ?? null;

  const readOwn = async (record: CharacterRecord, lang: Locale): Promise<string> => {
    if (record.handoverFrom) throw new Error('This character was handed over and is not re-encrypted yet. Open it once in the app first.');
    const identity = session.own();
    const campaign = await campaignOf(record);
    const [card, sheet, story, state] = await Promise.all([
      openOwnSection(record.id, 'card', record.sections.card, identity),
      openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
      openOwnSection(record.id, 'story', record.sections.story, identity),
      openOwnSection(record.id, 'state', record.sections.state, identity),
    ]);
    if (!sheet.ok) throw new Error('The sheet of this character could not be read.');
    const play = state.ok ? state.value : null;
    let derived: { sheet: CharacterSheet; content: RulesContent } | undefined;
    if (campaign) {
      const sources = await srdSources();
      derived = (await loadCharacterSheets({ campaignId: campaign.open.summary.id, keys: campaign.open.keys, identity, sources, own: [record], shared: [] })).get(record.id);
      if (!derived) throw new Error('The sheet could not be derived with the campaign content.');
    } else {
      const content = await srdContent();
      derived = { sheet: campaignPlaySheet(sheet.value.build, content, { play: play ?? undefined }), content };
    }
    const labels = createRulesLabels(await loadTranslations(lang), lang, derived.content, sheet.value.references);
    return sheetText({
      name: card.ok ? card.value.name : '(no name)',
      classLabel: card.ok ? card.value.classLabel : '',
      speciesLabel: card.ok ? card.value.speciesLabel : '',
      build: sheet.value.build,
      ...derived,
      labels,
      play,
      own: { status: record.status, notes: sheet.value.notes, story: story.ok ? story.value : null, campaign: campaign ? `${campaign.summary.title} (${campaign.summary.publicId})` : null },
    });
  };

  const readShared = async (open: OpenCampaign, record: CampaignCharacterRecord, lang: Locale): Promise<string> => {
    const sources = await srdSources();
    const derived = (await loadCharacterSheets({ campaignId: open.summary.id, keys: open.keys, identity: open.identity, sources, own: [], shared: [record] })).get(record.id);
    if (!derived) throw new Error('This character\'s sheet is not shared with the member.');
    const [card, sheet, state] = await Promise.all([
      openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, open.keys).catch(() => null),
      openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, open.keys),
      openGrantedSection(record.id, 'state', record.sections.state, record.owner.signingKeys, open.keys).catch(() => null),
    ]);
    if (!sheet.ok) throw new Error('This character\'s sheet is not shared with the member.');
    const labels = createRulesLabels(await loadTranslations(lang), lang, derived.content, sheet.value.references);
    return sheetText({
      name: card?.ok ? card.value.name : '(unknown)',
      classLabel: card?.ok ? card.value.classLabel : '',
      speciesLabel: card?.ok ? card.value.speciesLabel : '',
      build: sheet.value.build,
      ...derived,
      labels,
      play: state?.ok ? state.value : null,
      own: null,
    });
  };

  /** Stores one section of an own character; after a conflict (the page saved meanwhile) it reads again once */
  const appendTo = async (id: string, field: NoteField, addition: string): Promise<void> => {
    const identity = session.own();
    for (let attempt = 0; ; attempt += 1) {
      const record = attempt === 0 ? await ownRecord(id) : await fetchOwnCharacter(id);
      if (!record) throw new Error('No own character with this id. Use character_list.');
      if (record.handoverFrom) throw new Error('This character was handed over and is not re-encrypted yet. Open it once in the app first.');
      await campaignOf(record);
      try {
        if (field === 'play') {
          if (record.status !== 'complete') throw new Error('Play notes belong to finished characters; write to a story field of a draft instead.');
          const state = await openOwnSection(record.id, 'state', record.sections.state, identity);
          if (!state.ok) throw new Error('The character has no play state yet. Open it once in the app first.');
          const notes = appendNote(state.value.notes ?? '', addition, PLAY_NOTES_MAX);
          if (notes === null) throw new Error(`The play notes would get longer than ${PLAY_NOTES_MAX} characters.`);
          await saveSection(record.id, 'state', setPlayNotes(state.value, notes), state.handle, identity);
          return;
        }
        const story = await openOwnSection(record.id, 'story', record.sections.story, identity);
        if (!story.ok && (story.reason === 'damaged' || record.campaignId)) throw new Error(story.reason === 'damaged' ? 'The story of this character could not be read.' : 'The character has no story yet. Write the first one in the app.');
        const current: SectionValues['story'] = story.ok ? story.value : { version: 1, fields: Object.fromEntries(STORY_FIELDS.map((name) => [name, ''])) as Record<StoryField, string> };
        const value = appendNote(current.fields[field], addition, LIMITS.storyField);
        if (value === null) throw new Error(`The story field would get longer than ${LIMITS.storyField} characters.`);
        const handle = story.ok ? story.handle : newSectionHandle(record.keyVersion);
        await saveSection(record.id, 'story', { ...current, fields: { ...current.fields, [field]: value } }, handle, identity);
        return;
      } catch (err) {
        if (attempt === 0 && err instanceof CharacterApiError && err.status === 409) continue;
        throw err;
      }
    }
  };

  return [
    {
      name: 'character_list',
      title: 'List own characters',
      description: 'Lists the characters of the signed-in member with id, name, class, level, status (draft or complete) and campaign. Read one with character_read; characters of other members in a campaign come from campaign_roster.',
      readOnly: true,
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      async call(input) {
        only(input, []);
        try {
          const identity = session.own();
          const [records, campaigns] = await Promise.all([fetchOwnCharacters(), session.campaigns()]);
          const rows = await Promise.all(
            records.map(async (record) => {
              const card = await openOwnSection(record.id, 'card', record.sections.card, identity).catch(() => null);
              const campaign = campaigns.find((entry) => entry.id === record.campaignId);
              return {
                id: record.id,
                name: card?.ok ? card.value.name : '(unreadable)',
                classLabel: card?.ok ? card.value.classLabel : '',
                level: card?.ok ? card.value.level : null,
                status: record.status,
                campaign: campaign ? campaign.publicId : null,
                campaignTitle: campaign?.title ?? null,
              };
            }),
          );
          if (rows.length === 0) return { text: 'The member has no characters yet.', structured: { characters: [] } };
          const lines = rows.map((row) => `- ${row.id} "${row.name}" ${list([row.classLabel, row.level ? `level ${row.level}` : '', row.status, row.campaign ? `campaign ${row.campaignTitle} (${row.campaign})` : 'no campaign'])}`);
          return { text: lines.join('\n'), structured: { characters: rows } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'character_read',
      title: 'Read a character sheet',
      description:
        'Reads a character sheet with the values the character page shows: abilities, saves, Armor Class, hit points, skills, languages, features, spellcasting and conditions. For the member\'s own characters also the sheet notes, play notes and story. DM roles read the characters of a campaign shared with them: pass the campaign and the id from campaign_roster. A character in a campaign is read only while the assistant is active there.',
      readOnly: true,
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Character id from character_list or campaign_roster.' },
          campaign: { type: 'string', description: 'Public campaign id; needed only for characters of other members.' },
          language: { type: 'string', enum: ['en', 'de'], description: 'Language of rules names. Default en.' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['id', 'campaign', 'language']);
        const id = text(input, 'id', 36);
        if (!UUID.test(id)) return fail('"id" must be a character id from character_list or campaign_roster.');
        const publicId = input.campaign === undefined ? null : text(input, 'campaign', 20);
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        try {
          const own = await ownRecord(id.toLowerCase());
          if (own) return { text: await readOwn(own, lang), structured: { id: own.id, link: `${origin}${characterEditPath(own.publicId)}` } };
          if (!publicId) return fail('This is not one of the member\'s characters. For a character of another member pass the campaign.');
          const open = await session.open(publicId);
          const record = (await fetchCampaignCharacterLists(open.summary.id)).others.find((entry) => entry.id === id.toLowerCase());
          if (!record) return fail('No character with this id in the campaign. Use campaign_roster.');
          return { text: await readShared(open, record, lang), structured: { id: record.id } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'character_notes_append',
      title: 'Add to a character\'s notes',
      description:
        'Appends a paragraph to the play notes of one of the member\'s own finished characters (field "play", the default: only the member reads them, no DM approval) or to a story field (appearance, personality, ideals, bonds, flaws, backstory, secrets). Never changes the sheet itself. Write in the member\'s language. If the character page is open in the app, the member reloads it afterwards.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Own character id from character_list.' },
          field: { type: 'string', enum: [...NOTE_FIELDS], description: 'Default play.' },
          text: { type: 'string', maxLength: NOTE_MAX },
        },
        required: ['id', 'text'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['id', 'field', 'text']);
        const id = text(input, 'id', 36);
        if (!UUID.test(id)) return fail('"id" must be a character id from character_list.');
        const field: NoteField = choice(input, 'field', NOTE_FIELDS, 'play');
        const addition = text(input, 'text', NOTE_MAX);
        try {
          await appendTo(id.toLowerCase(), field, addition);
          return { text: field === 'play' ? 'Added to the play notes.' : `Added to the story field "${field}".`, structured: { id: id.toLowerCase(), field } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
