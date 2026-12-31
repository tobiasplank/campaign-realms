import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import DifferenceTable from '../DifferenceTable';
import { getTranslations } from '../../../i18n';
import type { Difference } from '../proposalText';

const show = (lang: 'en' | 'de', ...differences: Difference[]) => renderToStaticMarkup(<DifferenceTable differences={differences} t={getTranslations(lang).proposals} />);
const story = 'Grew up beside the mill and left it for the road.';

describe('DifferenceTable', () => {
  it('reads a change aloud as a sentence and hides the arrow', () => {
    expect(show('en', { label: 'Strength', before: '15', after: '17' })).toContain('<span class="sr-only">Strength: 15 before, 17 after</span>');
    const html = show('de', { label: 'Stärke', before: '15', after: '17' });
    expect(html).toContain('<span class="sr-only">Stärke: vorher 15, nachher 17</span>');
    expect(html.slice(html.indexOf('</span>'))).toMatch(/^<\/span><span aria-hidden="true"/);
  });

  it('puts long texts and those with lines of their own below each other', () => {
    expect(show('en', { label: 'Strength', before: '15', after: '17' })).not.toContain('data-stacked');
    expect(show('en', { label: 'Backstory', before: '–', after: story })).toContain('data-stacked');
    expect(show('en', { label: 'Bonds', before: 'Mill', after: 'Mill\nRoad' })).toContain('data-stacked');
  });
});
