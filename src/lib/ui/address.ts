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

const keyOf = (roles: readonly string[]) => roles.map((role, index) => (index === 0 ? role : role[0].toUpperCase() + role.slice(1))).join('');

/**
 * The sentence for this reader, filled in. Roles the sentence neither names
 * nor has a version for don't count (a line under its actor's name leaves the
 * actor out: "Sprints 60 ft"); without a version for all of the reader's roles the first one
 * with a version decides, without any the sentence names everyone. `you` is
 * the reader's id, or several where the roles hold ids of different kinds.
 * `list` joins names, commas by default.
 */
export function addressed(text: AddressedText, people: People, values: Record<string, string | number>, you: string | null | ReadonlySet<string>, nameOf: (id: string) => string, list: (names: string[]) => string = (names) => names.join(', ')): string {
  const isYou = (id: string) => (typeof you === 'string' ? id === you : !!you?.has(id));
  const parts = Object.entries(people).map(([role, who]) => ({ role, ids: typeof who === 'string' ? [who] : who }));
  const fill = (template: string, mine: readonly string[]) =>
    formatMessage(template, { ...values, ...Object.fromEntries(parts.map(({ role, ids }) => [role, list(ids.filter((id) => !isYou(id) || !mine.includes(role)).map(nameOf))])) });
  if (typeof text === 'string') return fill(text, []);
  const own = parts.filter(({ role, ids }) => ids.some(isYou) && (text.other.includes(`{${role}}`) || Object.hasOwn(text, role)));
  for (const mine of [own, ...own.map((part) => [part])]) {
    const roles = mine.map(({ role }) => role);
    const key = `${keyOf(roles)}${mine.some(({ ids }) => ids.some((id) => !isYou(id))) ? 'Also' : ''}`;
    if (key && Object.hasOwn(text, key)) return fill(text[key], roles);
  }
  return fill(text.other, []);
}

/** Words a sentence for one reader */
export type Say = (text: AddressedText, people: People, values?: Record<string, string | number>) => string;

/** `addressed` for a view: its reader, its names and lists as running text has them */
export function sayTo(you: string | null | ReadonlySet<string>, nameOf: (id: string) => string, lang: string): Say {
  const list = new Intl.ListFormat(lang, { type: 'conjunction' });
  return (text, people, values = {}) => addressed(text, people, values, you, nameOf, (names) => list.format(names));
}
