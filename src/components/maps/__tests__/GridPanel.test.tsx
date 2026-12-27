/** What the grid panel offers for uploaded pictures and for drawn maps (plan 09, phase 3) */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { getTranslations } from '../../../i18n';
import type { MapGridSettings } from '../../../lib/maps/map';
import '../../../lib/icons/maps';
import GridPanel from '../GridPanel';
import type { GridTool, useGridSettings } from '../useGridSettings';

const t = getTranslations('de').maps.grid;
const nothing = () => undefined;
const grid: MapGridSettings = { shape: 'square', size: 70, originX: 0, originY: 0, color: 'light', opacity: 40, shown: true };
const fit: GridTool = { kind: 'fit', from: { x: 0, y: 0 }, to: { x: 280, y: 280 }, columns: 4, rows: 4, uneven: false };

function panel(drawn: boolean, tool: GridTool | null) {
  const settings: ReturnType<typeof useGridSettings> = {
    open: true, grid, cell: { value: 5, unit: 'ft' }, tool, ready: true,
    begin: nothing, close: nothing, setShape: nothing, change: nothing, setCell: nothing, startFit: nothing, startEnd: nothing, startKnown: nothing, setTool: nothing, dropTool: nothing, keepTool: nothing,
  };
  return renderToStaticMarkup(<GridPanel lang="de" drawn={drawn} fogged={false} zoom={100} settings={settings} busy={false} onSave={nothing} onClose={nothing} />);
}

describe('GridPanel', () => {
  it('offers distorted maps and the other end only for uploaded pictures', () => {
    expect(panel(false, null)).toContain(t.fit);
    expect(panel(false, fit)).toContain(t.uneven);
    expect(panel(false, fit)).toContain(t.end);
  });

  it('leaves shape, spot and scale of a drawn map to its drawing', () => {
    for (const html of [panel(true, null), panel(true, fit)]) {
      expect(html).toContain(t.drawn);
      for (const text of [t.fit, t.uneven, t.end, t.known, t.cell]) expect(html).not.toContain(text);
      expect(html).toContain(t.strength);
    }
  });
});
