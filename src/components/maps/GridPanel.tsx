/**
 * Grid and scale of a map, for DM roles (plan 09, phase 3). Everything shows
 * on the map at once; "Save" stores it.
 */
import Button from '../base/Button';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Toggle from '../base/Toggle';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { CELL_LENGTHS, formatLength, sameCell } from '../../lib/maps/drawing/measures';
import type { GridShape } from '../../lib/maps/grid';
import { GRID_COLORS } from '../../lib/maps/map';
import { formatMessage } from '../../lib/ui/format';
import Slider from './draw/Slider';
import type { useGridSettings } from './useGridSettings';

const STRENGTHS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100] as const;
const FIT_MAX = 50;

export default function GridPanel({ lang, settings, busy, onSave, onClose }: { lang: Locale; settings: ReturnType<typeof useGridSettings>; busy: boolean; onSave: () => void; onClose: () => void }) {
  const t = getTranslations(lang).maps.grid;
  const { grid, cell, fit } = settings;
  const cells = cell === null || CELL_LENGTHS.some((length) => sameCell(length, cell)) ? CELL_LENGTHS : [cell, ...CELL_LENGTHS];
  const stepper = (label: string, value: number, onChange: (value: number) => void) => (
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-semibold text-fg-secondary">{label}</span>
      <NumberStepper label={label} value={value} min={1} max={FIT_MAX} onChange={onChange} decreaseLabel={t.fewer} increaseLabel={t.more} typeable />
    </div>
  );
  return (
    <section className="realm-map-grid-panel realm-map-panel" aria-label={t.title} data-map-panel="">
      <header className="flex items-center justify-between gap-2">
        <h3 className="font-serif text-base font-bold text-heading">{fit ? t.fitTitle : t.title}</h3>
        <Button variant="ghost" size="sm" aria-label={t.close} title={t.close} onClick={onClose}>
          <Icon name="close" />
        </Button>
      </header>
      {fit && grid ? (
        <div className="space-y-4">
          <p className="text-sm text-fg-secondary">{grid.shape === 'square' ? t.fitSquares : t.fitHexes}</p>
          {grid.shape === 'square' ? (
            <>
              {stepper(t.across, fit.columns, (columns) => settings.setFit({ ...fit, columns }))}
              {stepper(t.down, fit.rows, (rows) => settings.setFit({ ...fit, rows }))}
            </>
          ) : (
            stepper(t.steps, fit.columns, (columns) => settings.setFit({ ...fit, columns }))
          )}
          <p className="text-xs text-fg-muted">{t.fitHint}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={settings.dropFit}>
              {t.cancel}
            </Button>
            <Button variant="primary" size="sm" onClick={settings.keepFit}>
              {t.fitDone}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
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
          {grid && (
            <>
              {grid.shape !== 'square' && (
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
                value={cell ? String(cells.findIndex((length) => sameCell(length, cell))) : 'none'}
                options={[{ value: 'none', label: t.noScale }, ...cells.map((length, index) => ({ value: String(index), label: formatLength(1, length, lang) }))]}
                onChange={(index) => settings.setCell(cells[Number(index)] ?? null)}
              />
              <div>
                <p className="mb-1.5 text-sm font-semibold text-fg-secondary">{t.lines}</p>
                <SegmentedControl label={t.lines} value={grid.color} onChange={(color) => settings.change({ color })} options={GRID_COLORS.map((color) => ({ value: color, label: t[color] }))} />
              </div>
              <Slider label={t.strength} steps={STRENGTHS} value={grid.opacity} text={(percent) => formatMessage(t.percent, { percent })} onChange={(opacity) => settings.change({ opacity })} />
              <Toggle label={t.shown} description={t.shownHint} checked={grid.shown} onChange={(shown) => settings.change({ shown })} />
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t.cancel}
            </Button>
            <Button variant="primary" size="sm" busy={busy} onClick={onSave}>
              {t.save}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
