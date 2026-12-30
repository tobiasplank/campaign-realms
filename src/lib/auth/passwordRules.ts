/**
 * What a new password has to be like, for signing in and for the vault (block
 * "password rules" of the redesign, stage 2). The browser shows the
 * result while someone types (components/auth/NewPassword.tsx), the server asks
 * the same functions again for the password of the account; the one of the
 * vault never leaves the device. Passwords set earlier stay valid: nothing
 * here is asked when someone signs in or unlocks.
 */

export type PasswordKind = 'account' | 'vault';

export const PASSWORD_LENGTH: Readonly<Record<PasswordKind, number>> = { account: 12, vault: 16 };
/** The sign-in service reads no more of a password, in bytes */
const ACCOUNT_BYTES_MAX = 72;
/** Enough for every sentence; more would only cost time */
const VAULT_LENGTH_MAX = 1000;
/** Characters and words that have to be left once everything easy to guess is taken away */
const WORTH_MIN = 8;

export type PatternKind =
  /** Neighbours in the alphabet, among the digits or on the keyboard */
  | 'row'
  /** One character or one piece over and over */
  | 'repeat'
  | 'year'
  | 'date'
  /** The name of this app */
  | 'app'
  /** The name of the member */
  | 'name'
  | 'mail'
  /** Little is left beside words that everybody tries first */
  | 'common'
  /** Too few different characters */
  | 'few';

export interface Pattern {
  kind: PatternKind;
  /** The place in the password, as it was typed */
  part: string;
}

export interface PasswordCheck {
  length: boolean;
  tooLong: boolean;
  letters: boolean;
  digit: boolean;
  special: boolean;
  /** Everything that makes it easy to guess; null as long as the words are not there */
  patterns: readonly Pattern[] | null;
  ok: boolean;
}

export interface AboutMember {
  username?: string | null;
  email?: string | null;
}

const LETTERS_AND_DIGITS = ['abcdefghijklmnopqrstuvwxyz', '01234567890'];
const KEYBOARD = [
  'qwertzuiopü', 'qwertyuiop', 'azertyuiop', 'asdfghjklöä', 'yxcvbnm', 'zxcvbnm', 'qsdfghjklm', 'wxcvbn',
  '!@#$%^&*()', '!"§$%&/()=',
  '1qaz2wsx3edc4rfv5tgb6yhn7ujm', '1qay2wsx3edc4rfv5tgb6zhn7ujm',
];
const backwards = (text: string): string => [...text].reverse().join('');
const ROWS = [...LETTERS_AND_DIGITS, ...KEYBOARD].flatMap((row) => [row, backwards(row)]);
/** From here on a row counts as a pattern of its own; shorter ones only are worth little */
const ROW_MIN = 4;
const ROW_SHORT = 3;

const LOOKS_LIKE: Readonly<Record<string, string>> = { '@': 'a', '4': 'a', '3': 'e', '0': 'o', $: 's', '5': 's', '7': 't', '8': 'b' };

/** Lower case with as many places as before, so a place found in it is one of the password */
const lowered = (password: string): string =>
  Array.from({ length: password.length }, (_, place) => {
    const low = password.charAt(place).toLowerCase();
    return low.length === 1 ? low : password.charAt(place);
  }).join('');

/** The password as words are looked for: plain, and with the digits and signs that stand in for letters */
function readings(low: string): string[] {
  const read = (one: string) => low.replace(/./gsu, (sign) => (sign === '1' || sign === '!' ? one : (LOOKS_LIKE[sign] ?? sign)));
  return [...new Set([low, read('i'), read('l')])];
}

interface Place {
  from: number;
  to: number;
}

/** The longest row at each place, from left to right */
function rowsIn(low: string, min: number): Place[] {
  const found: Place[] = [];
  for (let from = 0; from <= low.length - min; from += 1) {
    let to = from;
    for (const row of ROWS) {
      let end = from + min;
      if (!row.includes(low.slice(from, end))) continue;
      while (end < low.length && row.includes(low.slice(from, end + 1))) end += 1;
      to = Math.max(to, end);
    }
    if (to === from) continue;
    found.push({ from, to });
    from = to - 1;
  }
  return found;
}

const isDay = (day: number, month: number): boolean => month >= 1 && month <= 12 && day >= 1 && day <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
/** Day and month in either order */
const isDayAndMonth = (a: string, b: string): boolean => isDay(Number(a), Number(b)) || isDay(Number(b), Number(a));

const MONTHS =
  'januar|january|februar|february|märz|maerz|march|april|mai|may|juni|june|juli|july|august|september|oktober|october|november|dezember|december';

function dateIn(low: string): string | null {
  const [apart, , first, second] = /(^|\D)(\d{1,2})[./ -](\d{1,2})[./ -]\d{2,4}(?!\d)/.exec(low) ?? [];
  if (apart && isDayAndMonth(first, second)) return apart.replace(/^\D/, '');
  const [yearFirst, month, day] = /\d{4}[./ -](\d{1,2})[./ -](\d{1,2})(?!\d)/.exec(low) ?? [];
  if (yearFirst && isDay(Number(day), Number(month))) return yearFirst;
  for (const [digits] of low.matchAll(/(?<!\d)\d{6}(?!\d)/g)) {
    const [a, b, c] = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)];
    if (isDayAndMonth(a, b) || isDay(Number(c), Number(b))) return digits;
  }
  for (const [short, a, b] of low.matchAll(/(?<!\d)(\d{2})\.(\d{2})(?!\d)/g)) if (isDay(Number(a), Number(b))) return short;
  return new RegExp(`(?<!\\d)\\d{1,2}[. -]{0,2}(?:${MONTHS})`).exec(low)?.[0] ?? null;
}

/** The words of a name or an address, longest first */
function piecesOf(text: string, wholeFrom: number): string[] {
  const low = text.trim().toLowerCase();
  const pieces = low.split(/[^\p{L}]+/u).filter((piece) => piece.length >= 4);
  return [...new Set([...(low.length >= wholeFrom ? [low] : []), ...pieces])].sort((a, b) => b.length - a.length);
}

function mailPieces(email: string): string[] {
  const [local = '', domain = ''] = email.split('@');
  return [...piecesOf(local, 4), ...piecesOf(domain.replace(/\.[^.]*$/, ''), 4)];
}

/** Where one of the words stands in one of the readings */
function placeOf(words: readonly string[], texts: readonly string[]): Place | null {
  for (const word of words) {
    for (const text of texts) {
      const from = text.indexOf(word);
      if (from >= 0) return { from, to: from + word.length };
    }
  }
  return null;
}

const WORD_MIN = 4;
const WORD_MAX = 16;

/**
 * What the password is worth without the words everybody tries first: a word
 * counts like two characters, a short row like one, every other character
 * once however often it stands there. Several unrelated words are enough.
 */
function worthOf(password: string, low: string, texts: readonly string[], common: ReadonlySet<string>): { worth: number; first: Place | null } {
  const words = new Set<string>();
  const rest = new Set<string>();
  let first: Place | null = null;
  let worth = 0;
  const rows = rowsIn(low, ROW_SHORT);
  for (let from = 0; from < low.length; ) {
    let word = '';
    for (let size = Math.min(WORD_MAX, low.length - from); size >= WORD_MIN && !word; size -= 1) {
      word = texts.map((text) => text.slice(from, from + size)).find((piece) => common.has(piece)) ?? '';
    }
    const row = word ? undefined : rows.find((place) => place.from === from);
    if (!word && !row) {
      rest.add(password.charAt(from));
      from += 1;
      continue;
    }
    const to = row ? row.to : from + word.length;
    first ??= { from, to };
    if (word) words.add(word);
    else worth += 1;
    from = to;
  }
  return { worth: worth + words.size * 2 + rest.size, first };
}

function patternsIn(password: string, about: AboutMember, common: ReadonlySet<string>): Pattern[] {
  const low = lowered(password);
  const texts = readings(low);
  const found: Pattern[] = [];
  const add = (kind: PatternKind, place: Place | null | undefined) => {
    const text = place && password.slice(place.from, place.to);
    // One reason for each place is enough
    if (text && !found.some((pattern) => pattern.part === text)) found.push({ kind, part: text });
  };
  const part = (text: string): Place => ({ from: low.indexOf(text), to: low.indexOf(text) + text.length });

  const name = texts.map((text) => /campaign[^a-z]*realms?|campaign|realms/.exec(text)).find((match) => match !== null);
  if (name) add('app', { from: name.index, to: name.index + name[0].length });
  if (about.username) add('name', placeOf(piecesOf(about.username, 3), texts));
  if (about.email) add('mail', placeOf(mailPieces(about.email), texts));
  for (const row of rowsIn(low, ROW_MIN)) add('row', row);
  const same = /(.)\1{3,}/su.exec(low)?.[0];
  const unit = /^(.+?)\1+$/su.exec(low)?.[1];
  if (same) add('repeat', part(same));
  else if (unit) add('repeat', { from: 0, to: unit.length });
  const date = dateIn(low);
  if (date) add('date', part(date));
  const year = /(?:19|20)\d\d/.exec(low)?.[0];
  if (year && !date?.includes(year)) add('year', part(year));

  if (found.length > 0) return found;
  const { worth, first } = worthOf(password, low, texts, common);
  if (worth >= WORTH_MIN) return found;
  return [first ? { kind: 'common', part: password.slice(first.from, first.to) } : { kind: 'few', part: '' }];
}

const NOTHING_KNOWN: AboutMember = {};

/**
 * Checks a new password. Without the words (`common`, loaded with
 * `loadCommonWords`) the patterns stay open and it is never fine.
 */
export function checkPassword(password: string, kind: PasswordKind, common: ReadonlySet<string> | null, about: AboutMember = NOTHING_KNOWN): PasswordCheck {
  const tooLong = kind === 'account' ? new TextEncoder().encode(password).length > ACCOUNT_BYTES_MAX : password.length > VAULT_LENGTH_MAX;
  const length = !tooLong && [...password].length >= PASSWORD_LENGTH[kind];
  const letters = /\p{Ll}/u.test(password) && /\p{Lu}/u.test(password);
  const digit = /\d/.test(password);
  const special = /[^\p{L}\p{N}]/u.test(password);
  const patterns = common && password && password.length <= VAULT_LENGTH_MAX ? patternsIn(password, about, common) : null;
  return { length, tooLong, letters, digit, special, patterns, ok: length && letters && digit && special && patterns?.length === 0 };
}

let words: Promise<ReadonlySet<string>> | null = null;

/** The words everybody tries first; loaded once somebody chooses a password */
export function loadCommonWords(): Promise<ReadonlySet<string>> {
  words ??= import('../../data/common-passwords.json').then(
    (file) => new Set(file.default.words.split(' ')),
    (err: unknown) => {
      words = null;
      throw err;
    },
  );
  return words;
}
