/**
 * Read tools for the other parts of a campaign (plan
 * 20261215_plan_claude_mcp_server.md, M2): members and characters (for
 * `@[character:<id>]` mentions and journal entries about them), the
 * in-game calendar (dates for journal entries; DM roles move its date as
 * the calendar panel does), shops and, for DM roles, the prepared
 * encounters. Everything is read through the loaders the
 * pages use, so the member sees exactly what the app shows them.
 */
import type { Tool, ToolResult } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, choice, InputError, objectArg, only, text } from '../input';
import type { PlainObject } from '../../../src/lib/validate';
import { loadTranslations, type Locale } from '../../../src/i18n';
import { fetchCampaignPlayers } from '../../../src/lib/characters/client';
import { openCharacterCards, type CardSummary } from '../../../src/lib/campaign/characterCards';
import { loadCalendar, saveCalendar } from '../../../src/lib/calendar/store';
import { addDays, addMonths, CALENDAR_LIMITS, formatGameDate, isValidDate, type CalendarPayload, type GameDate } from '../../../src/lib/calendar';
import { loadShops, shopRows, type OpenShop } from '../../../src/lib/shops';
import { loadPreparedEncounters, type OpenEncounter } from '../../../src/lib/encounters/sources';
import { loadWorldNodes, type WorldNode } from '../../../src/lib/world';
import { localize } from '../../../src/lib/srd/content';
import { srdContent } from '../rulesSource';
import { originHint, originTag, requireConfirmed } from '../origin';
import { explain, requireDm, requireModule, type ToolContext } from './context';
import { refKey, type RulesContent } from '../../../src/lib/rules/srd521/content';
import { loadCampaignLibrary } from '../../../src/lib/campaignContent/library';
import { wearersText } from '../../../src/lib/items/wearerView';
import { parseContentData } from '../../../src/lib/srd/schema';
import type { OpenCampaign } from '../session';

const fail = (message: string): ToolResult => ({ text: message, isError: true });
const LANGUAGE = { language: { type: 'string', enum: ['en', 'de'], description: 'Language of the member, for dates. Default en.' } } as const;

export interface RosterCharacter {
  id: string;
  name: string;
  level: number;
  classLabel: string;
  owner: string;
}

export function rosterLines(members: readonly { name: string; role: string }[], characters: readonly RosterCharacter[]): string {
  const people = members.map((member) => `- ${member.name} (${member.role})`);
  const heroes = characters.map((character) => `- @[character:${character.id}] ${character.name}, ${character.classLabel || 'no class'} level ${character.level}, played by ${character.owner}`);
  return [`Members:\n${people.join('\n') || '- none'}`, `Characters (mention them as @[character:<id>]):\n${heroes.join('\n') || '- none'}`].join('\n\n');
}

const clockText = (time: number): string => `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}`;

export function calendarText(calendar: CalendarPayload, formats: Parameters<typeof formatGameDate>[2]): string {
  const months = calendar.months.map((month, index) => `${index + 1}. ${month.name} (${month.days} days${month.outsideWeek ? ', outside the week' : ''})`).join(', ');
  const weekdays = calendar.weekdays.length ? calendar.weekdays.join(', ') : 'none';
  return `Current in-game date: ${formatGameDate(calendar, calendar.current, formats)}${calendar.time === undefined ? '' : `, ${clockText(calendar.time)}`}\nMonths: ${months}\nWeekdays: ${weekdays}`;
}

const STEP_MAX = 36_500;

const wholeNumber = (input: PlainObject, key: string, min: number, max: number): number => {
  const value = input[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new InputError(`"${key}" must be a whole number from ${min} to ${max}.`);
  return value;
};

/** The new date: `days` or `months` from the current one, or a `date` with month counted from 1 */
export function movedDate(calendar: CalendarPayload, input: PlainObject): GameDate {
  const given = ['days', 'months', 'date'].filter((key) => input[key] !== undefined);
  if (given.length !== 1) throw new InputError('Give exactly one of "days", "months" or "date".');
  if (input.days !== undefined) return addDays(calendar, calendar.current, wholeNumber(input, 'days', -STEP_MAX, STEP_MAX));
  if (input.months !== undefined) return addMonths(calendar, calendar.current, wholeNumber(input, 'months', -1200, 1200));
  const date = objectArg(input, 'date');
  only(date, ['year', 'month', 'day']);
  const wanted = { year: wholeNumber(date, 'year', 1, CALENDAR_LIMITS.year), month: wholeNumber(date, 'month', 1, calendar.months.length) - 1, day: wholeNumber(date, 'day', 1, CALENDAR_LIMITS.daysPerMonth) };
  if (!isValidDate(calendar, wanted)) throw new InputError(`"${calendar.months[wanted.month]?.name ?? 'This month'}" has ${calendar.months[wanted.month]?.days ?? 0} days.`);
  return wanted;
}

const nodeTitle = (nodes: readonly WorldNode[], id: string | null): string | null => (id ? (nodes.find((node) => node.id === id)?.payload.title ?? null) : null);

/** Stock line name: the snapshot of a campaign item, else the SRD item's name */
function stockName(ref: string, snapshot: string | undefined, content: RulesContent, lang: Locale): string {
  if (snapshot) return snapshot;
  const entry = content.get('item', content.resolve('item', ref));
  return entry ? localize(entry.name, lang, ['en']) : ref;
}

export function shopText(shop: OpenShop, nodes: readonly WorldNode[], content: RulesContent, lang: Locale, details: boolean, onlyFor: ReadonlyMap<string, string> = new Map()): string {
  const { payload } = shop;
  const papers = payload.papers?.length ?? 0;
  const where = nodeTitle(nodes, payload.worldId);
  const merchant = nodeTitle(nodes, payload.merchant.worldId) ?? payload.merchant.name;
  const head = `- ${shop.id} "${payload.name}"${where ? ` in ${where}` : ''}${merchant ? `, merchant ${merchant}` : ''}${payload.open ? '' : ' (closed)'}${shop.visibility === 'gm' ? ' [hidden from players]' : ''}: ${payload.stock.length} goods${papers ? `, ${papers} documents for sale` : ''}, prices ${payload.factor}%${originTag(...shopRows(shop))}`;
  if (!details) return head;
  const goods = payload.stock.map((line) => {
    const who = onlyFor.get(refKey(line.ref));
    return `  - ${stockName(line.ref, line.name, content, lang)}${line.quantity === null ? '' : ` x${line.quantity}`}${who ? ` (only for: ${who})` : ''}`;
  });
  return [head, payload.description ? `  ${payload.description}` : '', ...goods].filter(Boolean).join('\n');
}

/** Whom the campaign's own items fit (house rule "Only for"), by content id; only for details, since it opens the library */
async function wearersOfGoods(open: OpenCampaign, lang: Locale): Promise<Map<string, string>> {
  const [library, dictionary] = await Promise.all([loadCampaignLibrary(open.summary.id, open.keys, open.identity), loadTranslations(lang)]);
  return new Map(
    library.entries.flatMap((entry) => {
      const wearers = entry.kind === 'item' ? parseContentData('item', entry.payload.data)?.wearers : undefined;
      return wearers ? [[entry.id, wearersText(wearers, dictionary.wearers.who, dictionary.rules.sizes, lang)] as const] : [];
    }),
  );
}

/** Opponents that aren't SRD monsters are named in the app; their ids mean nothing to the model */
const SOURCE_WORDS = { srd: 'SRD monster', creature: 'campaign creature', npc: 'NPC', pc: 'player character', party: 'party' } as const;

export function encounterText(encounter: OpenEncounter, nodes: readonly WorldNode[]): string {
  const { payload } = encounter;
  const place = payload.location?.startsWith('world:') ? nodeTitle(nodes, payload.location.slice(6)) : null;
  const foes = payload.participants.filter((participant) => participant.side === 'enemies').map((participant) => `${participant.count}x ${participant.label ?? (participant.source === 'srd' ? participant.ref : SOURCE_WORDS[participant.source])}`);
  const played = payload.playedAt ? `, played ${payload.playedAt.slice(0, 10)}` : '';
  return `- ${encounter.id} "${payload.name}"${place ? ` at ${place}` : ''}${played}: ${foes.join(', ') || 'no opponents'}${payload.description ? ` — ${payload.description}` : ''}${originTag(encounter.handle)}`;
}

export function overviewTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'campaign_roster',
      title: 'Members and characters',
      description: 'Lists the members of a campaign with their roles and the characters with id, name, class, level and player. Mention characters in journal and quest texts as @[character:<id>].',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY }, required: ['campaign'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign']);
        const publicId = campaignArg(input);
        try {
          const open = await session.open(publicId);
          const { members, records } = await fetchCampaignPlayers(open.summary.id);
          const cards = await openCharacterCards(open.summary.id, records, open.identity);
          const characters = records.flatMap((record): RosterCharacter[] => {
            const card: CardSummary | undefined = cards.get(record.id);
            return card ? [{ id: record.id, name: card.name, level: card.level, classLabel: card.classLabel, owner: record.owner.name }] : [];
          });
          return { text: rosterLines(members, characters) };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'calendar_get',
      title: 'In-game calendar',
      description: 'Returns the current in-game date of the campaign and its months and weekdays. Use the date for journal entries (inGameDate).',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, ...LANGUAGE }, required: ['campaign'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'language']);
        const publicId = campaignArg(input);
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        try {
          const open = await session.open(publicId);
          const calendar = await loadCalendar(open.summary.id, open.keys, open.identity);
          if (!calendar) return { text: 'This campaign has no in-game calendar yet; DM roles set it up on the world page.' };
          return { text: calendarText(calendar.payload, (await loadTranslations(lang)).calendar.formats) + originHint(calendar.handle) };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'calendar_advance',
      title: 'Move the in-game date',
      description: 'DM roles: moves the campaign\'s current in-game date as the calendar panel does: by days or months (negative goes back), or to a date (month counted from 1). Every member sees the new date.',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          days: { type: 'integer', minimum: -STEP_MAX, maximum: STEP_MAX },
          months: { type: 'integer', minimum: -1200, maximum: 1200 },
          date: { type: 'object', properties: { year: { type: 'integer' }, month: { type: 'integer', minimum: 1 }, day: { type: 'integer', minimum: 1 } }, required: ['year', 'month', 'day'], additionalProperties: false },
          ...LANGUAGE,
        },
        required: ['campaign'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'days', 'months', 'date', 'language']);
        const publicId = campaignArg(input);
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        try {
          const open = await session.open(publicId);
          requireDm(open);
          const calendar = await loadCalendar(open.summary.id, open.keys, open.identity);
          if (!calendar) return fail('This campaign has no in-game calendar yet; DM roles set it up on the world page.');
          requireConfirmed(calendar.handle);
          const current = movedDate(calendar.payload, input);
          const formats = (await loadTranslations(lang)).calendar.formats;
          await saveCalendar(open.summary.id, { ...calendar.payload, current }, calendar, open.keys, open.identity);
          return { text: `The in-game date moved from ${formatGameDate(calendar.payload, calendar.payload.current, formats)} to ${formatGameDate(calendar.payload, current, formats)}.` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'shop_list',
      title: 'List shops',
      description: 'Lists the shops the member can see with place, merchant and number of goods; with details, also description and goods, and whom an item fits if only certain characters can equip it (everyone can still buy it). Prices and trading stay in the app.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, query: { type: 'string' }, details: { type: 'boolean' }, ...LANGUAGE }, required: ['campaign'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'query', 'details', 'language']);
        const publicId = campaignArg(input);
        const words = text(input, 'query', 200, false).toLowerCase().split(/\s+/).filter(Boolean);
        const details = input.details === true;
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        try {
          const open = await session.open(publicId);
          requireModule(open, 'shops');
          const [shops, nodes, content] = await Promise.all([loadShops(open.summary.id, open.keys, open.identity), loadWorldNodes(open.summary.id, open.keys, open.identity), srdContent()]);
          const found = shops.filter((shop) => words.every((word) => `${shop.payload.name} ${shop.payload.description}`.toLowerCase().includes(word)));
          const onlyFor = details && found.some((shop) => shop.payload.stock.some((line) => line.ref.startsWith('campaign:'))) ? await wearersOfGoods(open, lang) : undefined;
          return { text: found.length ? found.map((shop) => shopText(shop, nodes, content, lang, details, onlyFor)).join('\n') : 'No matching shops.' };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'encounter_list',
      title: 'List prepared encounters',
      description: 'DM roles: lists the prepared encounters with place, opponents, when they were last played and the description the players see. Running and changing fights stays in the app.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, query: { type: 'string' } }, required: ['campaign'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'query']);
        const publicId = campaignArg(input);
        const words = text(input, 'query', 200, false).toLowerCase().split(/\s+/).filter(Boolean);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          requireModule(open, 'encounters');
          const [encounters, nodes] = await Promise.all([loadPreparedEncounters(open.summary.id, open.keys, open.identity), loadWorldNodes(open.summary.id, open.keys, open.identity)]);
          const found = encounters.filter((encounter) => words.every((word) => `${encounter.payload.name} ${encounter.payload.description ?? ''}`.toLowerCase().includes(word)));
          return { text: found.length ? found.map((encounter) => encounterText(encounter, nodes)).join('\n') : 'No matching encounters.' };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
