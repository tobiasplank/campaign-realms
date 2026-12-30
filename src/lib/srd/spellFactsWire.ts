/**
 * Strict parser for the facts of the SRD spells that the server reads from
 * their English text and sends with the rules files of other languages
 * (rulesFiles.ts, `readSpellFacts`). Only what shows spells loads it.
 */
import { arr, bool, int, narrowed, obj, oneOf, parseWire, str, WireError, type Parser } from '../api/wire';
import type { CantripScaling, SpellFacts, UpcastRule } from '../rules/srd521/spellFacts';
import { campaignSpellFacts } from '../rules/srd521/freeSpellText';
import { isObject } from '../validate';
import { parseContentRef, type LocalizedText } from './content';
import { ABILITIES, AREA_SHAPES, CONDITIONS, DAMAGE_TYPES } from './schema';

/** "8d6", "1d4 + 1" or a fixed amount ("70") */
const dice = narrowed((value) => (typeof value === 'string' && /^\d{1,4}(?:d\d{1,3}(?: \+ \d{1,3})?)?$/.test(value) ? value : null));

/** Exactly three steps: character levels 5, 11 and 17 */
const three =
  <T>(parser: Parser<T>): Parser<[T, T, T]> =>
  (value, path) => {
    const [first, second, third, ...rest] = arr(parser)(value, path);
    if (first === undefined || second === undefined || third === undefined || rest.length > 0) throw new WireError(path ?? '');
    return [first, second, third];
  };

/** One of several shapes, told apart by `kind` */
const byKind =
  <T>(shapes: Record<string, Parser<T>>): Parser<T> =>
  (value, path) => {
    const kind = isObject(value) ? str(value.kind, path) : '';
    if (!Object.hasOwn(shapes, kind)) throw new WireError(path ?? '');
    return shapes[kind](value, path);
  };

const upcast = byKind<UpcastRule>({
  dice: obj({ kind: oneOf(['dice'] as const), dice, target: oneOf(['damage', 'healing'] as const) }),
  flat: obj({ kind: oneOf(['flat'] as const), amount: int, target: oneOf(['healing', 'hp', 'temp'] as const) }),
  targets: obj({ kind: oneOf(['targets'] as const), count: int, noun: oneOf(['target', 'dart', 'ray', 'bolt'] as const) }),
  area: obj({ kind: oneOf(['area'] as const), feet: int }),
  text: obj({ kind: oneOf(['text'] as const) }),
});

const cantrip = byKind<CantripScaling>({
  dice: obj({ kind: oneOf(['dice'] as const), steps: three(dice) }),
  count: obj({ kind: oneOf(['count'] as const), steps: three(int), noun: oneOf(['beam'] as const) }),
});

export const spellFactsWire: Parser<SpellFacts> = obj(
  { damage: arr(obj({ dice }, { type: oneOf(DAMAGE_TYPES), modifier: bool })), conditions: arr(oneOf(CONDITIONS)) },
  {
    attack: oneOf(['melee', 'ranged'] as const),
    save: oneOf(ABILITIES),
    heal: obj({ dice, modifier: bool }),
    area: obj({ shape: oneOf(AREA_SHAPES), size: int }, { width: int }),
    shots: int,
    upcast,
    cantrip,
    half: bool,
  },
);

/**
 * What an entry's text says: of SRD spells what the server read from the
 * English text (undefined where the page has that text itself, or the shape is
 * unknown), of campaign spells what their own text says in German or English
 */
export function entryTextFacts(entry: { ref: string; description?: LocalizedText; textFacts?: unknown } | null | undefined): SpellFacts | undefined {
  if (!entry) return undefined;
  if (entry.textFacts !== undefined) return parseWire(spellFactsWire, entry.textFacts) ?? undefined;
  if (parseContentRef(entry.ref)?.source !== 'campaign') return undefined;
  return campaignSpellFacts(entry.description?.en ?? Object.values(entry.description ?? {})[0]);
}
