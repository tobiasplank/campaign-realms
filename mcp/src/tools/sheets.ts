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
 * part DM roles approve) changes only through `character_update`.
 */
import type { Tool, ToolResult } from '../protocol';
import { choice, only, text } from '../input';
import { loadTranslations, type Locale } from '../../../src/i18n';
import { CharacterApiError, fetchOwnCharacter, fetchOwnCharacters, newSectionHandle, openOwnSection, saveSection, type SectionValues } from '../../../src/lib/characters/client';
import { PLAY_NOTES_MAX, setPlayNotes } from '../../../src/lib/play/state';
import { LIMITS, STORY_FIELDS, type StoryField } from '../../../src/lib/rules/srd521/parse';
import { characterEditPath } from '../../../src/lib/characters/paths';
import { campaignOfOwn, loadOwnCharacter, loadSharedCharacter, ownCharacter, viewOf, type LoadedCharacter } from '../characterSource';
import { storedProposal, waitingText } from '../waitingProposal';
import { isCampaignDm } from '../../../src/lib/rbac';
import { sheetText } from '../sheetText';
import { explain, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTE_MAX = 4000;
const NOTE_FIELDS = ['play', ...STORY_FIELDS] as const;
type NoteField = (typeof NOTE_FIELDS)[number];

const list = (values: readonly string[]) => values.filter(Boolean).join(', ');

/** Appends a paragraph to a text, or null when the result would be too long */
export function appendNote(current: string, addition: string, max: number): string | null {
  const next = current.trim() ? `${current.replace(/\s+$/, '')}\n\n${addition.trim()}` : addition.trim();
  return next.length > max ? null : next;
}

export function sheetTools({ session, origin }: ToolContext): Tool[] {
  /** Stores one section of an own character; after a conflict (the page saved meanwhile) it reads again once */
  const appendTo = async (id: string, field: NoteField, addition: string): Promise<void> => {
    const identity = session.own();
    for (let attempt = 0; ; attempt += 1) {
      const record = attempt === 0 ? await ownCharacter(id) : await fetchOwnCharacter(id);
      if (!record) throw new Error('No own character with this id. Use character_list.');
      if (record.handoverFrom) throw new Error('This character was handed over and is not re-encrypted yet. Open it once in the app first.');
      await campaignOfOwn(session, record);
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
          if (rows.length === 0) return { text: 'The member has no characters yet.' };
          const lines = rows.map((row) => `- ${row.id} "${row.name}" ${list([row.classLabel, row.level ? `level ${row.level}` : '', row.status, row.campaign ? `campaign ${row.campaignTitle} (${row.campaign})` : 'no campaign'])}`);
          return { text: lines.join('\n') };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'character_read',
      title: 'Read a character sheet',
      description:
        'Reads a whole character sheet with the values the character page shows: abilities with base, background and other increases, saves, Armor Class, hit points, hit dice, attacks, every skill, proficiencies, all choices with their slot ids, features, limited uses, spells with source and state, equipment with quantities, coins, Experience Points, approval and the points of a proposal that waits for the player. Stored values stand in square brackets (references such as srd:spell:light, slot ids, use keys); the writing tools take them. Limited uses read "left of maximum" with the rest that brings them back. For the member\'s own characters also the sheet notes, play notes and story; the story of other members\' characters only when the player shares it (the answer says so when not). DM roles read the characters of a campaign shared with them: pass the campaign and the id from campaign_roster. A character in a campaign is read only while the assistant is active there.',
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
          const own = await ownCharacter(id.toLowerCase());
          /** What waits for the player, so nobody proposes it twice */
          const waits = async (character: LoadedCharacter): Promise<string> => {
            if (!character.campaign || (character.proposal !== 'sent' && character.proposal !== 'draft')) return '';
            const { open } = character.campaign;
            const asOwner = character.own !== null && !isCampaignDm(open.summary.role);
            try {
              const [{ waiting }, dictionary] = await Promise.all([storedProposal(open, character.id, asOwner), loadTranslations(lang)]);
              return waitingText(waiting, { build: character.section.build, content: character.content, labels: character.labels, dictionary });
            } catch (err) {
              console.error('[characters] Reading the waiting proposal failed:', err instanceof Error ? err.name : 'unknown');
              return '';
            }
          };
          const mine = own && (await loadOwnCharacter(session, own, lang));
          if (mine) return { text: `${sheetText(viewOf(mine))}${await waits(mine)}\n\nId: ${mine.id}\nEdit in the app: ${origin}${characterEditPath(mine.publicId)}` };
          if (!publicId) return fail('This is not one of the member\'s characters. For a character of another member pass the campaign.');
          const shared = await loadSharedCharacter(await session.open(publicId), id.toLowerCase(), lang);
          return { text: `${sheetText(viewOf(shared))}${await waits(shared)}\n\nId: ${shared.id}` };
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
          return { text: field === 'play' ? 'Added to the play notes.' : `Added to the story field "${field}".` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
