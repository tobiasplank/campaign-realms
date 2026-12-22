/**
 * Encounters for the assistant (plan 20261215_plan_claude_mcp_server.md):
 * reading the running fight (M5 first part: turn order, whose turn it is,
 * health and conditions, the latest events as the cockpit describes them)
 * and preparing an encounter with a description for DM roles. The assistant
 * never acts in a fight (decided 2026-12-16). State comes from `deriveState`
 * like on the encounter page; players read it through `playerView`. Hit
 * points of player characters show to every member, as in the app's target
 * picker; those of monsters and NPCs and Armor Class only to DM roles.
 * Prepared encounters are built only from SRD monsters and the campaign's
 * own creatures, checked by `parseEncounterPayload` and stored through
 * `savePreparedEncounter`; loot and difficulty are set in the app's wizard.
 */
import type { Tool, ToolResult } from '../protocol';
import { AI_PROPERTY, aiArg, CAMPAIGN_PROPERTY, campaignArg, choice, count, InputError, only, optionalId, text, textList } from '../input';
import type { AiStage } from '../../../src/lib/campaignContent/aiMark';
import { loadTranslations, type Locale } from '../../../src/i18n';
import type { TranslationDictionary } from '../../../src/i18n/en';
import { isCampaignDm } from '../../../src/lib/rbac';
import { loadPausedEncounter, loadRunningEncounter, type LoadedEncounter } from '../../../src/lib/encounters/client';
import { playerView } from '../../../src/lib/encounters/conceal';
import { describeEncounter } from '../../../src/lib/encounters/describe';
import { formatMessage } from '../../../src/lib/ui/format';
import { deriveState, type Combatant, type EncounterState } from '../../../src/lib/encounters/state';
import { ENCOUNTER_DESCRIPTION_MAX, ENCOUNTER_NAME_MAX, ENCOUNTER_NOTES_MAX, ENCOUNTER_PARTICIPANTS_MAX, ENCOUNTER_TAG_MAX, ENCOUNTER_TAGS_MAX, PARTICIPANT_COUNT_MAX, PARTICIPANT_LABEL_MAX, parseEncounterPayload, participantKey, type EncounterPayload, type PreparedParticipant } from '../../../src/lib/encounters/prepared';
import { savePreparedEncounter } from '../../../src/lib/encounters/sources';
import { encountersPath } from '../../../src/lib/encounters/titles';
import { loadMonsterIndex } from '../../../src/lib/companions/creatures';
import { fetchCampaignContent } from '../../../src/lib/campaignContent/client';
import { loadWorldNodes, type WorldNode } from '../../../src/lib/world';
import { isObject, type PlainObject } from '../../../src/lib/validate';
import { explain, requireDm, requireModule, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

const RECENT_DEFAULT = 12;
const RECENT_MAX = 40;

export interface StateWords {
  health: TranslationDictionary['encounters']['run']['health'];
  conditions: Record<string, string>;
}

function combatantLine(item: Combatant, state: EncounterState, dm: boolean, words: StateWords): string {
  const parts = [`${item.pid === state.turn ? '>' : '-'} ${item.name || 'Unknown'}`, `${item.kind}, ${item.side}`, item.initiative === null ? 'no initiative yet' : `initiative ${item.initiative}`];
  if (item.pc) parts.push(`HP ${item.pc.hp}/${item.pc.hpMax}${item.pc.temp ? ` +${item.pc.temp} temp` : ''}${item.pc.dead ? ', dead' : item.pc.dying ? ', dying' : ''}`);
  else if (dm && item.hp) parts.push(`HP ${item.hp.hp}/${item.hp.hpMax}${item.hp.temp ? ` +${item.hp.temp} temp` : ''}`);
  else parts.push(words.health[item.health]);
  if (dm && item.stats?.ac != null) parts.push(`AC ${item.stats.ac}`);
  if (item.conditions.length) parts.push(`conditions: ${item.conditions.map((condition) => words.conditions[condition] ?? condition).join(', ')}`);
  if (item.concentrating) parts.push('concentrating');
  if (item.surprised) parts.push('surprised');
  if (item.gaveUp) parts.push('gave up');
  if (item.spent.length) parts.push(`used: ${item.spent.join(', ')}`);
  if (item.hidden) parts.push('hidden from players until its first turn');
  return parts.join(' | ');
}

/** The fight as text; `lines` are the cockpit's event descriptions, newest last */
export function encounterStateText(state: EncounterState, lines: readonly string[], dm: boolean, words: StateWords): string {
  const current = state.combatants.find((item) => item.pid === state.turn);
  const head = [`Fight "${state.title || 'Untitled'}", round ${state.round || 'not started'}${current ? `, turn of ${current.name || 'Unknown'}` : ''}.`];
  if (state.brief?.place) head.push(`Place: ${state.brief.place}`);
  if (state.brief?.description) head.push(state.brief.description);
  const order = state.combatants.map((item) => combatantLine(item, state, dm, words));
  const recent = lines.length ? lines.map((line) => `- ${line}`).join('\n') : '- none';
  return [head.join('\n'), `Turn order (> marks the current turn):\n${order.join('\n') || '- nobody joined yet'}`, `Latest events:\n${recent}`].join('\n\n');
}

export function endedText(state: EncounterState, endedAt: string): string {
  const result = state.result ? `, result: ${state.result}` : '';
  const xp = state.xp !== null ? `, ${state.xp} XP each` : '';
  return `No fight is running. The last one, "${state.title || 'Untitled'}", ended at ${endedAt}${result}${xp}.`;
}

/** Paused fights stand still: title, round and since when, the latest first */
export function pausedText(fights: readonly { state: EncounterState; pausedAt: string }[]): string {
  return ['No fight is running. Paused by a Dungeon Master:', ...fights.map(({ state, pausedAt }) => `- "${state.title || 'Untitled'}", round ${state.round || 'not started'}, paused since ${pausedAt}`)].join('\n');
}

function render(loaded: LoadedEncounter, dm: boolean, dictionary: TranslationDictionary, recent: number): string {
  if (!loaded.encounter && !loaded.ended) return 'No fight is running.';
  const full = deriveState(loaded.events, loaded.authority);
  const state = dm ? full : playerView(full);
  if (!loaded.encounter && loaded.ended) return endedText(state, loaded.ended.endedAt);
  const words: StateWords = { health: dictionary.encounters.run.health, conditions: dictionary.contentWizard.vocabulary.conditions };
  const lines = describeEncounter(loaded.events, loaded.authority, dictionary.cockpitChat.encounter, words.health, dictionary.encounters.attack.outcomes, words.conditions, dictionary.rules.abilities).map((line) => (line.kind === 'round' ? `${formatMessage(dictionary.cockpitChat.encounter.roundDivider, { round: line.round ?? 0 })}: ${line.text}` : line.text));
  return encounterStateText(state, lines.slice(-recent), dm, words);
}

const OPPONENT_SIDES = ['enemies', 'allies', 'neutral'] as const;

export interface OpponentArg {
  /** SRD monster slug or name, or the id of a campaign creature */
  monster: string;
  count: number;
  side: (typeof OPPONENT_SIDES)[number];
  label?: string;
}

export interface PrepareArgs {
  name: string;
  description: string;
  dmNotes: string;
  placeId: string | null;
  tags: string[];
  opponents: OpponentArg[];
  ai: AiStage;
}

const PREPARE_KEYS = ['name', 'description', 'dmNotes', 'placeId', 'tags', 'opponents', 'ai'] as const;

export function parsePrepareArgs(input: PlainObject): PrepareArgs {
  const raw = input.opponents ?? [];
  if (!Array.isArray(raw) || raw.length > ENCOUNTER_PARTICIPANTS_MAX) throw new InputError(`"opponents" must be a list of at most ${ENCOUNTER_PARTICIPANTS_MAX} entries.`);
  const opponents = raw.map((item: unknown): OpponentArg => {
    if (!isObject(item)) throw new InputError('Every opponent must be an object with "monster".');
    only(item, ['monster', 'count', 'side', 'label']);
    const amount = item.count === undefined ? 1 : count(item, 'count', PARTICIPANT_COUNT_MAX);
    if (amount < 1) throw new InputError(`"count" must be a whole number from 1 to ${PARTICIPANT_COUNT_MAX}.`);
    const label = text(item, 'label', PARTICIPANT_LABEL_MAX, false);
    return { monster: text(item, 'monster', 120), count: amount, side: choice(item, 'side', OPPONENT_SIDES, 'enemies'), ...(label ? { label } : {}) };
  });
  return {
    name: text(input, 'name', ENCOUNTER_NAME_MAX),
    description: text(input, 'description', ENCOUNTER_DESCRIPTION_MAX, false),
    dmNotes: text(input, 'dmNotes', ENCOUNTER_NOTES_MAX, false),
    placeId: optionalId(input, 'placeId'),
    tags: textList(input, 'tags', ENCOUNTER_TAGS_MAX, ENCOUNTER_TAG_MAX),
    opponents,
    ai: aiArg(input) ?? 'generated',
  };
}

export interface MonsterChoice {
  slug: string;
  names: readonly string[];
}

const fold = (value: string): string => value.trim().toLocaleLowerCase();

/** The participant for an opponent: an SRD monster by slug or name, or a campaign creature by id */
export function opponentParticipant(opponent: OpponentArg, monsters: readonly MonsterChoice[], creatures: ReadonlySet<string>, key: string): PreparedParticipant {
  const base = { key, count: opponent.count, side: opponent.side, ...(opponent.label ? { label: opponent.label } : {}) };
  if (creatures.has(opponent.monster)) return { ...base, source: 'creature', ref: opponent.monster };
  const wanted = fold(opponent.monster);
  const found = monsters.find((monster) => monster.slug === wanted) ?? monsters.find((monster) => monster.names.some((name) => fold(name) === wanted));
  if (!found) throw new InputError(`"${opponent.monster}" is neither an SRD monster nor a creature of this campaign. Use the SRD name (for example "Goblin Warrior") or create the creature in the app first.`);
  return { ...base, source: 'srd', ref: found.slug };
}

/** The stored payload, checked as readers check it */
export function preparedPayload(args: PrepareArgs, participants: PreparedParticipant[], nodes: readonly WorldNode[]): EncounterPayload {
  if (args.placeId && !nodes.some((node) => node.id === args.placeId)) throw new InputError('placeId is not in the world register. Use world_list or world_create.');
  const payload = parseEncounterPayload({
    v: 1,
    name: args.name,
    ...(args.description ? { description: args.description } : {}),
    ...(args.dmNotes ? { dmNotes: args.dmNotes } : {}),
    ...(args.placeId ? { location: `world:${args.placeId}` } : {}),
    ...(args.tags.length ? { tags: args.tags } : {}),
    participants,
    ai: args.ai,
  });
  if (!payload) throw new InputError('The encounter does not fit the limits of the app (names, texts, tags or opponents).');
  return payload;
}

export function encounterTools({ session, origin }: ToolContext): Tool[] {
  return [
    {
      name: 'encounter_prepare',
      title: 'Prepare an encounter',
      description: 'DM roles: prepares an encounter with a name, the description players see in the lobby, DM notes, a place from the world register, tags and opponents (SRD monsters by name or slug, or campaign creatures by id). It is only stored; loot, difficulty, pictures and starting the fight are done by the DM in the app. The assistant never runs fights.',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          name: { type: 'string', maxLength: ENCOUNTER_NAME_MAX },
          description: { type: 'string', maxLength: ENCOUNTER_DESCRIPTION_MAX, description: 'What the players read before the fight.' },
          dmNotes: { type: 'string', maxLength: ENCOUNTER_NOTES_MAX, description: 'Only DM roles read them: tactics, secrets.' },
          placeId: { type: 'string', description: 'World register node where it happens (world_list).' },
          tags: { type: 'array', items: { type: 'string', maxLength: ENCOUNTER_TAG_MAX }, maxItems: ENCOUNTER_TAGS_MAX },
          opponents: {
            type: 'array',
            maxItems: ENCOUNTER_PARTICIPANTS_MAX,
            items: {
              type: 'object',
              properties: {
                monster: { type: 'string', description: 'SRD monster name or slug (e.g. "Wolf", "goblin-warrior"), or the id of a campaign creature.' },
                count: { type: 'integer', minimum: 1, maximum: PARTICIPANT_COUNT_MAX },
                side: { type: 'string', enum: [...OPPONENT_SIDES], description: 'Default enemies.' },
                label: { type: 'string', maxLength: PARTICIPANT_LABEL_MAX, description: 'Name shown instead of the monster name, e.g. "Bandit captain".' },
              },
              required: ['monster'],
              additionalProperties: false,
            },
          },
          ...AI_PROPERTY,
        },
        required: ['campaign', 'name'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', ...PREPARE_KEYS]);
        const publicId = campaignArg(input);
        const args = parsePrepareArgs(input);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          requireModule(open, 'encounters');
          const [index, creatureRows, nodes] = await Promise.all([loadMonsterIndex(), fetchCampaignContent(open.summary.id, ['creature']), loadWorldNodes(open.summary.id, open.keys, open.identity)]);
          if (args.opponents.length > 0 && index.length === 0) return fail('The SRD monster list could not be loaded. Try again.');
          const monsters = index.map((entry) => ({ slug: entry.slug, names: Object.values(entry.name) }));
          const creatures = new Set(creatureRows.map((row) => row.id));
          const participants = args.opponents.map((opponent) => opponentParticipant(opponent, monsters, creatures, participantKey()));
          const payload = preparedPayload(args, participants, nodes);
          const saved = await savePreparedEncounter(open.summary.id, payload, null, open.keys, open.identity);
          const link = `${origin}${encountersPath(publicId)}?encounter=${saved.id}`;
          return { text: `Prepared encounter ${saved.id} "${payload.name}" with ${participants.length} opponent group(s). The DM checks loot and difficulty and starts it in the app: ${link}`, structured: { id: saved.id, link } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'encounter_state',
      title: 'Read the running fight',
      description: 'Shows the running fight as the member sees it in the app (or which fights are paused): round, whose turn it is, turn order with health and conditions, and the latest events. DM roles also see hit points of monsters and NPCs, Armor Class and hidden opponents. Acting in the fight stays in the app.',
      inputSchema: {
        type: 'object',
        properties: { ...CAMPAIGN_PROPERTY, recent: { type: 'integer', minimum: 0, maximum: RECENT_MAX, description: `Number of latest events, default ${RECENT_DEFAULT}.` }, language: { type: 'string', enum: ['en', 'de'], description: 'Language of the member, for health and condition words. Default en.' } },
        required: ['campaign'],
        additionalProperties: false,
      },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'recent', 'language']);
        const publicId = campaignArg(input);
        const recent = input.recent === undefined ? RECENT_DEFAULT : count(input, 'recent', RECENT_MAX);
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        try {
          const open = await session.open(publicId);
          requireModule(open, 'encounters');
          const [loaded, dictionary] = await Promise.all([loadRunningEncounter(open.summary.id, open.identity), loadTranslations(lang)]);
          if (!loaded.encounter && loaded.paused.length > 0) {
            const paused = await Promise.all(loaded.paused.map(async (item) => ({ item, fight: await loadPausedEncounter(open.summary.id, item, open.identity) })));
            return { text: pausedText(paused.map(({ item, fight }) => ({ state: deriveState(fight.events, fight.authority), pausedAt: item.pausedAt }))) };
          }
          return { text: render(loaded, isCampaignDm(open.summary.role), dictionary, recent) };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
