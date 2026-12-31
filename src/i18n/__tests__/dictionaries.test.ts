/**
 * Dictionary checks (audit fix plan WP-22, F-A10-11; replaces the planned
 * dictionary script): English and German have the same keys and placeholders,
 * German never keeps an English text by accident ([I18N-2]) and server code
 * never translates without the request's locale ([I18N-4]).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { de } from '../de';
import { en } from '../en';

type Leaf = { path: string; en: string; de: unknown };

function leaves(english: unknown, german: unknown, path = '', out: Leaf[] = []): Leaf[] {
  if (typeof english === 'string') {
    out.push({ path, en: english, de: german });
    return out;
  }
  if (english && typeof english === 'object') {
    const other = german && typeof german === 'object' ? (german as Record<string, unknown>) : {};
    for (const [key, value] of Object.entries(english)) leaves(value, other[key], path ? `${path}.${key}` : key, out);
  }
  return out;
}

function keysOf(value: unknown, path = '', out: string[] = []): string[] {
  if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) keysOf(child, path ? `${path}.${key}` : key, out);
  else out.push(path);
  return out;
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

/**
 * Words German shares with English (SRD terms the German SRD keeps, loan
 * words, names, language names in their own language, units and abbreviations); a text made only of these, or one
 * without lower-case letters (code formats), may be the same in both languages.
 */
const SHARED_WORDS = new Set(
  `campaignrealms filter oval sand mail dashboard details problem feedback system google github discord online audits status administrator banner avatar timer minute journal quests
   navigation album int cha charisma religion neutral illusion expertise option name srd version initiative material ritual text monster mod bonus maximum normal
   npc npcs alternative finesse aberration verbal deep forest frost ancient gold midnight realm amethyst sanctum cinzel eb garamond alegreya inter png jpeg webp max
   marker mb h fa optional reserve in ring original trivial temp bank info codex wiki person planet region register quest browser kg km
   imperial standard chat checks encounter encounters streams claude desktop code linux macos windows
   owner co dm dms session sessions
   alpha beta build
   english deutsch
   roadmap one shots edda marn
   admin limits
   theme orange
   land homebrew`
    .split(/\s+/)
    .filter(Boolean),
);

const sharedText = (text: string) =>
  !/[a-z]/.test(text) ||
  text
    .replace(/\{\w+\}/g, ' ')
    .replace('Campaign Realms', ' ')
    .toLowerCase()
    .split(/[^a-zäöüß]+/)
    .filter((word) => word.length > 0)
    .every((word) => SHARED_WORDS.has(word) || /^[a-z]$/.test(word));

describe('dictionaries', () => {
  const all = leaves(en, de);

  it('have the same keys', () => {
    expect(keysOf(de).sort()).toEqual(keysOf(en).sort());
  });

  it('use the same placeholders in both languages', () => {
    const mismatched = all.filter((leaf) => typeof leaf.de !== 'string' || placeholders(leaf.de).join() !== placeholders(leaf.en).join());
    expect(mismatched.map((leaf) => leaf.path)).toEqual([]);
  });

  it('keep no English text in German', () => {
    const same = all.filter((leaf) => leaf.de === leaf.en && !sharedText(leaf.en));
    expect(same.map((leaf) => `${leaf.path} = ${leaf.en}`)).toEqual([]);
  });
});

/** Every sentence with versions for its reader (`[I18N-7]`, src/lib/ui/address.ts): `other` beside keys made of role names */
function addressedTexts(value: unknown, path = '', out: { path: string; texts: Record<string, string> }[] = []) {
  if (!value || typeof value !== 'object') return out;
  const entries = Object.entries(value);
  const plural = entries.every(([key]) => ['zero', 'one', 'two', 'few', 'many', 'other'].includes(key));
  if (typeof Object.getOwnPropertyDescriptor(value, 'other')?.value === 'string' && !plural && entries.every(([, text]) => typeof text === 'string')) out.push({ path, texts: Object.fromEntries(entries) });
  else for (const [key, child] of entries) addressedTexts(child, path ? `${path}.${key}` : key, out);
  return out;
}

/** The roles a key joins, in small letters: `attackerTarget`, `namesAlso` */
const rolesOf = (key: string) => key.replace(/Also$/, '').split(/(?=[A-Z])/).map((role) => role.toLowerCase());

describe('sentences for their reader', () => {
  const all = [...addressedTexts(en), ...addressedTexts(de)];
  it('are found', () => {
    expect(all.length).toBeGreaterThan(100);
  });
  it('never name the role the reader has, except the others of a list', () => {
    const wrong = all.flatMap(({ path, texts }) =>
      Object.entries(texts).flatMap(([key, text]) => {
        if (key === 'other') return [];
        const named = placeholders(text).filter((name) => rolesOf(key).includes(name.toLowerCase()));
        return key.endsWith('Also') === named.length > 0 ? [] : [`${path}.${key}`];
      }),
    );
    expect(wrong).toEqual([]);
  });
  it('use no placeholder the sentence with names does not have', () => {
    const wrong = all.flatMap(({ path, texts }) => Object.entries(texts).flatMap(([key, text]) => (placeholders(text).every((name) => texts.other.includes(`{${name}}`)) ? [] : [`${path}.${key}`])));
    expect(wrong).toEqual([]);
  });
});

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === '__tests__' || name === 'i18n') continue;
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx|astro)$/.test(name)) out.push(path);
  }
  return out;
}

describe('server translations', () => {
  it('always name the locale', () => {
    // translate(locale, key, params): a key in the first place means the locale was left out
    const missing = sourceFiles('src').filter((path) => /\btranslate\(\s*['"`][a-zA-Z]+\./.test(readFileSync(path, 'utf8')));
    expect(missing).toEqual([]);
  });
});
