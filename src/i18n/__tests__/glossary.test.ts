/**
 * German terms (glossary in src/i18n/glossary.de.md, plan
 * 20261219_plan_ui_feedback_round.md, phase 4): the roles and game words
 * players use at the table. Old terms stay out of the German dictionary.
 */
import { describe, expect, it } from 'vitest';
import { de } from '../de';

function strings(value: unknown, path = ''): { path: string; text: string }[] {
  if (typeof value === 'string') return [{ path, text: value }];
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => strings(item, path ? `${path}.${key}` : key));
  return [];
}

const FORBIDDEN: { term: RegExp; use: string }[] = [
  { term: /spielleit/i, use: 'DM' },
  { term: /\bSL\b|\bSL-/, use: 'DM' },
  { term: /eigentümer/i, use: 'Owner / Co-Owner' },
  { term: /besitzerin|mitbesitz|co-besitz/i, use: 'Owner / Co-Owner' },
  { term: /begegnung/i, use: 'Encounter' },
  { term: /sitzung/i, use: 'Session' },
  { term: /hausrege/i, use: 'Homebrew' },
  { term: /kampagneninhalt|inhaltsbereich/i, use: 'Inhalte / eigene Inhalte' },
  { term: /DM-Rollen/, use: 'DMs' },
  { term: /spielende[ns]?\b(?! person)/i, use: 'Spieler' },
  { term: /kodex|\bcodex/i, use: 'Wiki' },
  { term: /spieler (?:&|und) charaktere/i, use: 'Charaktere' },
  { term: /weltregister|registereintr/i, use: 'Welt' },
  { term: /abenteu(?:r?er)gruppe/i, use: 'Gruppe' },
  { term: /gruppenlager/i, use: 'Truhe' },
  { term: /feedback/i, use: 'Rückmeldung' },
];

/** Login sessions are not game sessions; what members agreed to keeps its words */
const ALLOWED = (path: string) => path === 'auth.errors.sessionExpired' || path.startsWith('assistant.');

describe('German glossary', () => {
  const all = strings(de);

  it.each(FORBIDDEN)('uses no old term $term (use $use)', ({ term }) => {
    const found = all.filter((entry) => term.test(entry.text) && !ALLOWED(entry.path)).map((entry) => `${entry.path}: ${entry.text}`);
    expect(found).toEqual([]);
  });

  it('names the roles as players do', () => {
    expect(de.roles).toMatchObject({ dm: 'DM', player: 'Spieler', guest: 'Gast' });
    expect(de.crowns).toMatchObject({ owner: 'Owner', deputy: 'Co-Owner' });
  });
});
