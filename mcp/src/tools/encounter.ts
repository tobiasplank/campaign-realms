/**
 * The running fight for the assistant (plan 20261215_plan_claude_mcp_server.md,
 * M5 first part): turn order, whose turn it is, health and conditions, and the
 * latest events as the cockpit describes them. Read only: actions in a fight
 * stay in the app (decision D6). State comes from `deriveState` like on the
 * encounter page; players read it through `playerView`. Hit points of player
 * characters show to every member, as in the app's target picker; those of
 * monsters and NPCs and Armor Class only to DM roles.
 */
import type { Tool, ToolResult } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, choice, count, only } from '../input';
import { loadTranslations, type Locale } from '../../../src/i18n';
import type { TranslationDictionary } from '../../../src/i18n/en';
import { isCampaignDm } from '../../../src/lib/rbac';
import { loadRunningEncounter, type LoadedEncounter } from '../../../src/lib/encounters/client';
import { playerView } from '../../../src/lib/encounters/conceal';
import { describeEncounter } from '../../../src/lib/encounters/describe';
import { deriveState, type Combatant, type EncounterState } from '../../../src/lib/encounters/state';
import { explain, requireModule, type ToolContext } from './context';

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

function render(loaded: LoadedEncounter, dm: boolean, dictionary: TranslationDictionary, recent: number): string {
  if (!loaded.encounter && !loaded.ended) return 'No fight is running.';
  const full = deriveState(loaded.events, loaded.authority);
  const state = dm ? full : playerView(full);
  if (!loaded.encounter && loaded.ended) return endedText(state, loaded.ended.endedAt);
  const words: StateWords = { health: dictionary.encounters.run.health, conditions: dictionary.contentWizard.vocabulary.conditions };
  const lines = describeEncounter(loaded.events, loaded.authority, dictionary.cockpitChat.encounter, words.health, dictionary.encounters.attack.outcomes, words.conditions, dictionary.rules.abilities).map((line) => line.text);
  return encounterStateText(state, lines.slice(-recent), dm, words);
}

export function encounterTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'encounter_state',
      title: 'Read the running fight',
      description: 'Shows the running fight as the member sees it in the app: round, whose turn it is, turn order with health and conditions, and the latest events. DM roles also see hit points of monsters and NPCs, Armor Class and hidden opponents. Acting in the fight stays in the app.',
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
          return { text: render(loaded, isCampaignDm(open.summary.role), dictionary, recent) };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
