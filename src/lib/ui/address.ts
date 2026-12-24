/**
 * Whom a sentence is about: where exactly one character of the reader takes
 * part, the app says "you" instead of its name (`[I18N-7]`, plan
 * documentation/20261224_plan_address_you.md). The dictionaries hold a whole
 * sentence for each part the reader can have in it; no component counts own
 * characters or puts "you" into a sentence itself. Stored data keeps names.
 */
import { formatMessage } from './format';

/**
 * A sentence and its versions for the reader: `other` names everyone, each
 * further key is a role (`attacker`, `target`) that the reader has, or
 * several at once (`attackerTarget`). Where a role is a list that holds
 * others beside the reader, the key ends in `Also` and the placeholder names
 * only them ("You escaped. Also escaped: Grim.").
 */
export type AddressedText = string | ({ readonly other: string } & Readonly<Record<string, string>>);

/** Who has which role in the sentence: an id, or a list of them */
export type People = Readonly<Record<string, string | readonly string[]>>;

/** The one own id among those taking part; null with none or several, where names say more */
export function readerOf(ids: Iterable<string>, mine: (id: string) => boolean): string | null {
  const own = [...new Set(ids)].filter(mine);
  return own.length === 1 ? own[0] : null;
}

/** The sentence for this reader, filled in; without a version for the reader's role it names everyone */
export function addressed(text: AddressedText, people: People, values: Record<string, string | number>, you: string | null, nameOf: (id: string) => string): string {
  const parts = Object.entries(people).map(([role, who]) => ({ role, ids: typeof who === 'string' ? [who] : who }));
  const named = (skip: string | null) => ({ ...values, ...Object.fromEntries(parts.map(({ role, ids }) => [role, ids.filter((id) => id !== skip).map(nameOf).join(', ')])) });
  if (typeof text === 'string') return formatMessage(text, named(null));
  const own = you === null ? [] : parts.filter(({ ids }) => ids.includes(you));
  if (own.length === 0) return formatMessage(text.other, named(null));
  const also = own.some(({ ids }) => ids.some((id) => id !== you));
  const key = `${own.map(({ role }, index) => (index === 0 ? role : role[0].toUpperCase() + role.slice(1))).join('')}${also ? 'Also' : ''}`;
  return Object.hasOwn(text, key) ? formatMessage(text[key], named(you)) : formatMessage(text.other, named(null));
}
