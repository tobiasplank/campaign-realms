/**
 * Server-side render of stat blocks with the generated SRD monsters: every
 * monster renders in both languages without runtime errors.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getTranslations } from '../../../i18n';
import type { LocalizedText } from '../../../lib/srd/content';
import type { MonsterData } from '../../../lib/srd/schema';
import StatBlock from '../StatBlock';
import { formatChallengeRating } from '../statBlockLines';

const monsters: { slug: string; name: LocalizedText; data: MonsterData }[] = JSON.parse(
  readFileSync(new URL('../../../data/srd/5.2.1/monsters.json', import.meta.url), 'utf8'),
);
const bySlug = (slug: string) => monsters.find((monster) => monster.slug === slug)!;

describe('StatBlock', () => {
  it('renders the numbers and sections of a stat block', () => {
    const goblin = bySlug('goblin-warrior');
    const html = renderToStaticMarkup(<StatBlock name={goblin.name} data={goblin.data} locale="en" dictionary={getTranslations('en')} />);
    expect(html).toContain('Goblin Warrior');
    expect(html).toContain('10 (3d6)');
    expect(html).toContain('+2 (12)');
    expect(html).toContain('1/4 (XP 50; PB +2)');
    expect(html).toContain('Bonus Actions');
    expect(html).toContain('<strong class="font-semibold text-fg">Nimble Escape.</strong>');
  });

  it('shows the CC-BY notice with the license link only for SRD stat blocks (audit WP-07)', () => {
    const goblin = bySlug('goblin-warrior');
    const dictionary = getTranslations('en');
    const plain = renderToStaticMarkup(<StatBlock name={goblin.name} data={goblin.data} locale="en" dictionary={dictionary} />);
    expect(plain).not.toContain(dictionary.srdEntry.notice);
    const srd = renderToStaticMarkup(<StatBlock name={goblin.name} data={goblin.data} locale="en" dictionary={dictionary} srd={{ modified: true }} />);
    expect(srd).toContain(dictionary.srdEntry.notice);
    expect(srd).toContain(dictionary.srdEntry.modified);
    expect(srd).toContain('href="/imprint#srd-license"');
  });

  it('uses German labels, texts and number formats', () => {
    const dragon = bySlug('adult-gold-dragon');
    const html = renderToStaticMarkup(<StatBlock name={dragon.name} data={dragon.data} locale="de" dictionary={getTranslations('de')} />);
    expect(html).toContain('Ausgewachsener Golddrache');
    expect(html).toContain('17 (EP 18.000 oder 20.000 im Hort; ÜB +6)');
    expect(html).toContain('Legendäre Aktionen');
    expect(html).toContain('243 (18W12 + 126)');
  });

  it('renders every SRD monster in both languages', () => {
    for (const locale of ['en', 'de'] as const) {
      const dictionary = getTranslations(locale);
      for (const monster of monsters) {
        expect(() => renderToStaticMarkup(<StatBlock name={monster.name} data={monster.data} locale={locale} dictionary={dictionary} />)).not.toThrow();
      }
    }
  });

  it('formats fractional challenge ratings', () => {
    expect([0, 0.125, 0.25, 0.5, 3].map(formatChallengeRating)).toEqual(['0', '1/8', '1/4', '1/2', '3']);
  });
});
