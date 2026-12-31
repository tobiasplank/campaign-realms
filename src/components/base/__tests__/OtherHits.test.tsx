import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { getTranslations } from '../../../i18n';
import OtherHits from '../OtherHits';

const base = { dictionary: getTranslations('de'), query: ' Drachenhort ', chosen: 'Offen', onShow: () => undefined, onReset: () => undefined };
const text = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('OtherHits', () => {
  it('says that nothing was found, where the hits are and leads there', () => {
    const shown = text(<OtherHits {...base} hits={{ label: 'Beendet', count: 1, more: false }} stage />);
    expect(shown).toContain('Nichts gefunden');
    expect(shown).toContain('Unter „Offen“ passt nichts zu „Drachenhort“. In „Beendet“ gibt es einen Treffer.');
    expect(shown).toContain('Treffer in „Beendet“ zeigen');
    expect(shown).toContain('Suche und Filter zurücksetzen');
  });

  it('is one line below hits that are shown', () => {
    const shown = text(<OtherHits {...base} hits={{ label: 'Alle', count: 3, more: true }} stage />);
    expect(shown).toContain('In „Alle“ gibt es 3 weitere Treffer.');
    expect(shown).not.toContain('Nichts gefunden');
    expect(shown).not.toContain('Suche und Filter zurücksetzen');
  });

  it('offers the reset once where several filters narrow the list', () => {
    const shown = text(<OtherHits {...base} onReset={undefined} chosen={null} hits={{ label: '', count: 2, more: false }} />);
    expect(shown).toContain('Ohne ihn gibt es 2 Treffer.');
    expect(shown.match(/zurücksetzen/g)).toHaveLength(1);
  });
});
