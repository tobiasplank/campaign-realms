/**
 * Every translation key the code names exists in both dictionaries (audit
 * WP-06, F-A6-15): literal keys of `t(...)`, `locals.t(...)` and
 * `translate(locale, ...)` calls must lead to a text, and the fixed part of a
 * template key (`auth.errors.${code}`) must lead to a group of texts.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { de } from '../de';
import { en } from '../en';

const ROOT = join(process.cwd(), 'src');
const SOURCE = /\.(astro|ts|tsx)$/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'i18n' ? [] : sources(path);
    return SOURCE.test(name) ? [path] : [];
  });
}

function at(dictionary: unknown, path: string): unknown {
  let current = dictionary;
  for (const key of path.split('.')) {
    if (typeof current !== 'object' || current === null || !(key in current)) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

// t('a.b'), locals.t("a.b"), context.locals.t(`a.${x}`), translate(locale, 'a.b')
const CALL = /(?:(?<![\w$])t\(|\.t\(|(?<![\w$])translate\([^,()]+,)\s*(['"`])([a-zA-Z0-9_.]+)(\$\{)?/g;

const found = sources(ROOT).flatMap((file) => {
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(CALL)].map((match) => ({ file: file.slice(ROOT.length + 1), key: match[2], template: match[1] === '`' && match[3] === '${' }));
});

describe('translation keys', () => {
  it('finds the calls it checks', () => {
    expect(found.length).toBeGreaterThan(300);
    const sample = "t('a.b'); locals.t(\"c.d\", { x }); context.locals.t(`e.${code}`); translate(locale, 'f.g'); format('h.i'); x.t2('j')";
    expect([...sample.matchAll(CALL)].map((match) => match[2])).toEqual(['a.b', 'c.d', 'e.', 'f.g']);
  });

  it('lead to a text in English and German', () => {
    const missing = found.flatMap(({ file, key, template }) => {
      const path = template ? key.replace(/\.$/, '') : key;
      return [en, de].flatMap((dictionary, index) => {
        const value = at(dictionary, path);
        const ok = template ? typeof value === 'object' && value !== null : typeof value === 'string';
        return ok ? [] : [`${file}: ${key}${template ? '${...}' : ''} (${index === 0 ? 'en' : 'de'})`];
      });
    });
    expect(missing).toEqual([]);
  });
});
