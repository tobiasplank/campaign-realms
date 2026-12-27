/**
 * Grid and scale of a map, for DM roles (plan 09, phase 3). Everything shows
 * on the map at once; "Save" stores it.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Toggle from '../base/Toggle';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { mapIcon } from '../../lib/icons/maps';
import { CELL_LENGTHS, formatLength, sameCell } from '../../lib/maps/drawing/measures';
import type { GridShape } from '../../lib/maps/grid';
import { GRID_COLORS } from '../../lib/maps/map';
import { hexStrength } from '../../lib/maps/view/gridLines';
import { formatMessage } from '../../lib/ui/format';
import Slider from './draw/Slider';
import LengthFields from './LengthFields';
import type { useGridSettings } from './useGridSettings';

const STRENGTHS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100] as const;
const FIT_MAX = 50;
/** So little of its strength is left that a grid can hardly be seen */
const FAINT = 0.2;

export default function GridPanel({ lang, drawn, fogged, zoom, settings, busy, onSave, onClose }: { lang: Locale; /** Shape, spot and scale come from its drawing */ drawn: boolean; fogged: boolean; /** Percent, as the map shows it */ zoom: number; settings: ReturnType<typeof useGridSettings>; busy: boolean; onSave: () => void; onClose: () => void }) {
  const t = getTranslations(lang).maps.grid;
  const { grid, cell, tool, ready } = settings;
  const squares = grid?.shape === 'square';
  const listed = cell ? CELL_LENGTHS.findIndex((length) => sameCell(length, cell)) : -1;
  /** The far end lies where the panel stands: it moves to the other side */
  const farRight = tool?.kind === 'end' && tool.from.x > tool.base.originX;
  /** The DM types the length of a cell */
  const [typing, setTyping] = useState(false);
  const own = typing || (cell !== null && listed < 0);
  /** Small hexagons aren't drawn (`hexStrength`): without a word the grid would seem lost */
  const tooFar = grid !== null && !squares && hexStrength(grid.size, zoom / 100) < FAINT;
  const lengthMissing = grid !== null && !drawn && own && cell === null;
  const stepper = (label: string, value: number, onChange: (value: number) => void) => (
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-semibold text-fg-secondary">{label}</span>
      <NumberStepper label={label} value={value} min={1} max={FIT_MAX} onChange={onChange} decreaseLabel={t.fewer} increaseLabel={t.more} typeable />
    </div>
  );
  return (
    <section className="realm-map-grid-panel realm-map-panel" aria-label={t.title} data-map-panel="" data-left={farRight ? '' : undefined}>
      <header className="flex items-center justify-between gap-2">
        <h3 className="font-serif text-base font-bold text-heading">{tool ? (tool.kind === 'known' ? t.known : t.fitTitle) : t.title}</h3>
        <Button variant="ghost" size="sm" aria-label={t.close} title={t.close} onClick={onClose}>
          <Icon name="close" />
        </Button>
      </header>
      {tooFar && (
        <p className="mb-3 flex items-center gap-2 text-sm text-fg-secondary" role="status">
          <Icon name="search" className="text-gold" />
          {t.zoomIn}
        </p>
      )}
      {tool && grid && !drawn ? (
        <div className="space-y-4">
          <p className="text-sm text-fg-secondary">{tool.kind === 'known' ? t.knownText : tool.kind === 'end' ? (squares ? t.endSquares : t.endHexes) : squares ? t.fitSquares : t.fitHexes}</p>
          {tool.kind === 'fit' && (
            <>
              {stepper(squares ? t.across : t.steps, tool.columns, (columns) => settings.setTool({ ...tool, columns }))}
              {squares && stepper(t.down, tool.rows, (rows) => settings.setTool({ ...tool, rows }))}
              {squares && <Toggle label={t.uneven} description={t.unevenHint} checked={tool.uneven} onChange={(uneven) => settings.setTool({ ...tool, uneven })} />}
            </>
          )}
          {tool.kind === 'known' && <LengthFields lang={lang} label={t.distance} value={tool.length} onChange={(length) => settings.setTool({ ...tool, length })} />}
          <p className="text-xs text-fg-muted" role="status">
            {tool.kind === 'known' ? (ready && cell ? formatMessage(t.knownCell, { length: formatLength(1, cell, lang, 2) }) : t.knownHint) : tool.kind === 'end' ? (ready ? t.endHint : t.endFar) : ready ? (squares ? t.fitHint : t.fitHintHexes) : t.fitNone}
          </p>
          {tool.kind === 'fit' && (
            <Button variant="secondary" size="sm" icon="crosshair" fullWidth disabled={!ready} onClick={settings.startEnd}>
              {t.end}
            </Button>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={settings.dropTool}>
              {t.cancel}
            </Button>
            <Button variant="primary" size="sm" disabled={!ready} onClick={settings.keepTool}>
              {t.fitDone}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {drawn ? <p className="text-sm text-fg-secondary">{grid ? t.drawn : t.drawnNone}</p> : (
          <SegmentedControl<GridShape | 'none' | 'hex'>
            label={t.shape}
            value={grid === null ? 'none' : grid.shape === 'square' ? 'square' : 'hex'}
            onChange={(shape) => settings.setShape(shape === 'none' ? null : shape === 'hex' ? 'hex_point' : shape)}
            options={[
              { value: 'none', label: t.none },
              { value: 'square', label: t.square },
              { value: 'hex', label: t.hex },
            ]}
          />
          )}
          {grid && (
            <>
              {!drawn && (
                <>
                  {!squares && (
                    <SegmentedControl<GridShape>
                      label={t.turn}
                      value={grid.shape}
                      onChange={settings.setShape}
                      options={[
                        { value: 'hex_point', label: t.point },
                        { value: 'hex_flat', label: t.flat },
                      ]}
                    />
                  )}
                  <Button variant="secondary" size="sm" icon="crosshair" fullWidth onClick={settings.startFit}>
                    {t.fit}
                  </Button>
                  <SelectField
                    label={t.cell}
                    value={own ? 'own' : listed < 0 ? 'none' : String(listed)}
                    options={[{ value: 'none', label: t.noScale }, ...CELL_LENGTHS.map((length, index) => ({ value: String(index), label: formatLength(1, length, lang) })), { value: 'own', label: t.ownLength }]}
                    onChange={(choice) => {
                      setTyping(choice === 'own');
                      if (choice !== 'own') settings.setCell(CELL_LENGTHS[Number(choice)] ?? null);
                    }}
                  />
                  {own && <LengthFields lang={lang} label={t.length} value={cell} required onChange={(length) => (setTyping(true), settings.setCell(length))} />}
                  <Button variant="secondary" size="sm" icon={mapIcon('ruler')} fullWidth onClick={() => (setTyping(false), settings.startKnown())}>
                    {t.known}
                  </Button>
                </>
              )}
              <div>
                <p className="mb-1.5 text-sm font-semibold text-fg-secondary">{t.lines}</p>
                <SegmentedControl label={t.lines} value={grid.color} onChange={(color) => settings.change({ color })} options={GRID_COLORS.map((color) => ({ value: color, label: t[color] }))} />
              </div>
              <Slider label={t.strength} steps={STRENGTHS} value={grid.opacity} text={(percent) => formatMessage(t.percent, { percent })} onChange={(opacity) => settings.change({ opacity })} />
              <Toggle label={t.dashed} checked={grid.dashed === true} onChange={(on) => settings.change({ dashed: on || undefined })} />
              {squares && <Toggle label={t.exact} description={t.exactHint} checked={grid.exact === true} onChange={(on) => settings.change({ exact: on || undefined })} />}
              <Toggle label={t.shown} description={fogged ? t.shownHintFog : t.shownHint} checked={grid.shown} onChange={(shown) => settings.change({ shown })} />
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t.cancel}
            </Button>
            <Button variant="primary" size="sm" busy={busy} disabled={lengthMissing} onClick={onSave}>
              {t.save}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
