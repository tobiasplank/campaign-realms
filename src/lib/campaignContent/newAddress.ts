/**
 * The address of the wizard for new content remembers that only DM roles
 * shall see it (`visibility=gm`) and for whom a character option is meant
 * (`unlock`), so loading the page again never opens the entry for more
 * people than before. It says only the kind of the choice ([SEC-1]): which
 * parties and characters were chosen, names and descriptions stay out of
 * the address, and the wizard asks for them again.
 */
import type { CharacterOptionRule } from './payload';

const PARAM = 'visibility';
const UNLOCK = 'unlock';

/** What the address may say about the characters that get a new option */
const UNLOCK_WORDS = ['off', 'all', 'all-approval', 'selected', 'selected-approval'] as const;
type UnlockWord = (typeof UNLOCK_WORDS)[number];

/** Whether new content starts for DM roles only; anything but the party's own word counts as that */
export function startsHidden(search: string): boolean {
  const values = new URLSearchParams(search).getAll(PARAM);
  return values.some((value) => value !== 'party');
}

/** The same address with or without the word that only DM roles see the entry */
export function withHidden(href: string, hidden: boolean): string {
  const url = new URL(href);
  if (hidden) url.searchParams.set(PARAM, 'gm');
  else url.searchParams.delete(PARAM);
  return url.pathname + url.search + url.hash;
}

/** The kind of a choice without the parties and characters in it */
function unlockWord(rule: CharacterOptionRule | null): UnlockWord {
  if (!rule) return 'off';
  const kind = rule.scope === 'all' ? 'all' : 'selected';
  return rule.requiresApproval ? `${kind}-approval` : kind;
}

/**
 * Who may use a new character option: what the address says, otherwise
 * `usual`, or nobody when only DM roles see the entry. An unknown word
 * opens it for nobody; a selection comes back empty.
 */
export function startingUnlock(search: string, usual: CharacterOptionRule | null): CharacterOptionRule | null {
  const values = new URLSearchParams(search).getAll(UNLOCK);
  if (values.length === 0) return startsHidden(search) ? null : usual;
  const word = values.length === 1 ? UNLOCK_WORDS.find((entry) => entry === values[0]) : undefined;
  if (!word || word === 'off') return null;
  return { scope: word.startsWith('all') ? 'all' : { parties: [], characters: [] }, ...(word.endsWith('-approval') ? { requiresApproval: true } : {}) };
}

/** The same address with the visibility and the kind of the unlock (`undefined`: the entry is no character option) */
export function withChoices(href: string, hidden: boolean, rule: CharacterOptionRule | null | undefined): string {
  const url = new URL(withHidden(href, hidden), href);
  if (rule === undefined) url.searchParams.delete(UNLOCK);
  else url.searchParams.set(UNLOCK, unlockWord(rule));
  return url.pathname + url.search + url.hash;
}
