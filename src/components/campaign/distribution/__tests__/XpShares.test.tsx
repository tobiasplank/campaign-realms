/** The cards of the Experience Points step: what really comes or goes, and what screen readers hear */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { en } from '../../../../i18n/en';
import XpShares from '../XpShares';

const card = { name: 'Bram', level: 1, classLabel: 'Rogue', portrait: null };
const shown = (before: number, amount: number) =>
  renderToStaticMarkup(
    <XpShares recipients={[{ key: 'a', name: 'Bram' }]} cards={new Map([['a', card]])} standingOf={() => before} shares={{ a: amount }} mode="each" percents={{}} onPercents={() => undefined} individual={{}} onIndividual={() => undefined} remainder={null} t={en.distribution} lang="en" />,
  );
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('the Experience Points of one character', () => {
  it('takes no more than there is', () => {
    expect(text(shown(120, -500))).toContain('120 -120 = 0 XP');
    expect(text(shown(0, -500))).not.toContain('-500');
  });

  it('tells name, total and the level reached in one region of its own', () => {
    const live = [...shown(0, 300).matchAll(/aria-live="polite">([^<]*)</g)].map((match) => match[1]);
    expect(live).toHaveLength(1);
    expect(live[0]).toMatch(/^Bram: 300 XP · .*2/);
  });
});
