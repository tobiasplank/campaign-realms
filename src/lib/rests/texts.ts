/**
 * The words of the shared rest: times, lengths and what it brings a
 * character. Dice are named in the reader's language.
 */
import type { TranslationDictionary } from '../../i18n/en';
import { restOfLength, type RestLength } from '../calendar/time';
import { localDice } from '../play/dice';
import { localize } from '../srd/content';
import { formatMessage } from '../ui/format';
import type { RestGains } from './gains';

type Texts = TranslationDictionary['rests'];
type RollLabels = TranslationDictionary['characters']['rolls'];

const counted = (texts: { one: string; other: string }, count: number, more: Record<string, string> = {}) => formatMessage(count === 1 ? texts.one : texts.other, { count, ...more });

/** "4:30": the game's clock has 24 hours in every language */
export const clockText = (time: number): string => `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`;

/** "1 Stunde und 30 Minuten" */
export function lengthText(minutes: number, lang: string): string {
  const unit = (value: number, name: 'hour' | 'minute') => new Intl.NumberFormat(lang, { style: 'unit', unit: name, unitDisplay: 'long' }).format(value);
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  const parts = [...(hours > 0 ? [unit(hours, 'hour')] : []), ...(rest > 0 || hours === 0 ? [unit(rest, 'minute')] : [])];
  return new Intl.ListFormat(lang, { type: 'conjunction' }).format(parts);
}

/** What the rest is for this character; null when it brings them nothing */
export const restFor = (gains: Pick<RestGains, 'trance' | 'down'>, minutes: number): RestLength | null => (gains.down ? null : restOfLength(minutes, gains.trance === true));

/** One or two short sentences: "13 Trefferpunkte, dann voll. Alle 3 Zauberplätze, 1 Trefferwürfel zurück" */
export function gainText(gains: RestGains, minutes: number, lang: string, texts: Texts, rolls: RollLabels): string {
  const t = texts.gains;
  if (gains.down) return t.down;
  const kind = restFor(gains, minutes);
  if (!kind) return t.none;
  const gain = gains[kind];
  const names = gain.uses.map((name) => localize(name, lang, ['en']));
  const back = (things: string[]) => (things.length > 0 ? [formatMessage(t.back, { things: things.join(', ') })] : []);
  const slots = gain.slots > 0 ? [counted(t.slots, gain.slots)] : [];
  if (kind === 'short') {
    const bonus = gains.con === 0 ? '' : gains.con > 0 ? ` + ${gains.con}` : ` - ${-gains.con}`;
    const dice = gain.dice.map(({ die, count }) => counted(t.spend, count, { dice: `${localDice(`1d${die}`, rolls)}${bonus}` }));
    const sentences = [...dice, ...back([...slots, ...names])];
    return sentences.length > 0 ? sentences.join('. ') : t.nothing;
  }
  const dice = gain.dice.reduce((sum, { count }) => sum + count, 0);
  const sentences = [gain.hp > 0 ? counted(t.hp, gain.hp) : t.full, ...back([...slots, ...(dice > 0 ? [counted(t.dice, dice)] : []), ...names])];
  // An elf who trances finishes earlier than the others
  return (restOfLength(minutes) === 'long' ? sentences : [...sentences, t.trance]).join('. ');
}
