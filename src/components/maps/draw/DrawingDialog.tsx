/**
 * What belongs to a whole drawing: title, place, ground, size and grid (plan
 * 20261224_plan_map_drawing.md, step 6). Creates a new drawing, or changes an
 * open one.
 */
import { useId, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import NumberStepper from '../../base/NumberStepper';
import OptionCard from '../../base/OptionCard';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import WorldPicker from '../../world/WorldPicker';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/codex';
import '../../../i18n/parts/mapDrawing';
import '../../../i18n/parts/world';
import type { MaterialId } from '../../../lib/maps/drawing/materials';
import { AREA_NAMES, AREAS, CELL_LENGTHS, formatLength, sameCell, SIDE, type AreaName } from '../../../lib/maps/drawing/measures';
import { isForTravel } from '../../../lib/maps/drawing/roads';
import type { DrawingSettings } from '../../../lib/maps/drawing/settings';
import { MAP_LIMITS } from '../../../lib/maps/map';
import { formatMessage } from '../../../lib/ui/format';
import type { WorldGraph } from '../../../lib/world';
import styles from '../../../styles/map-drawing.late.css?url';
import type { ListedMap } from '../../../lib/maps/overview';
import FolderField from '../FolderField';
import type { MapAccess } from '../OpenMapPage';
import Swatches from './Swatches';
import WaysToMap, { type WayToMap } from './WaysToMap';

export { styles };

const GROUNDS = ['meadow@1', 'forest-floor@1', 'sand@1', 'snow@1', 'earth@1', 'rock@1', 'flagstones@1', 'planks@1', 'water@1'] as const satisfies readonly MaterialId[];
const NEW_GRID = { shape: 'square', color: 'dark', opacity: 40, shown: true } as const;
const NEW: DrawingSettings = { title: '', x: 0, y: 0, ...AREAS.house, ground: GROUNDS[0], grid: NEW_GRID };

interface DrawingDialogProps {
  lang: Locale;
  access: MapAccess;
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  /** Their folders can be chosen */
  items: readonly ListedMap[];
  /** The settings of an open drawing; missing for a new one */
  current?: DrawingSettings;
  /** The finished map keeps its own title, folder and place */
  finished?: boolean;
  /** Place a new map shows, chosen in its window */
  placeId?: string | null;
  /** A new map: changes to uploading */
  onWay?: (way: WayToMap) => void;
  onClose: () => void;
  /** Throws when it could not be stored */
  onDone: (settings: DrawingSettings) => Promise<void> | void;
}

const areaOf = ({ width, height, cell }: DrawingSettings): AreaName | 'own' =>
  AREA_NAMES.find((name) => AREAS[name].width === width && AREAS[name].height === height && cell !== null && sameCell(AREAS[name].cell, cell)) ?? 'own';

export default function DrawingDialog({ lang, access, graph, reloadGraph, items, current, finished = false, placeId = null, onWay, onClose, onDone }: DrawingDialogProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.mapDrawing.setUp;
  const areaLabel = useId();
  const [draft, setDraft] = useState<DrawingSettings>(() => current ?? { ...NEW, title: (placeId && graph?.byId.get(placeId)?.payload.title) || '', ...(placeId ? { placeId } : {}) });
  const [area, setArea] = useState(() => areaOf(draft));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const set = (change: Partial<DrawingSettings>) => setDraft((before) => ({ ...before, ...change }));
  const cell = draft.cell ?? AREAS.house.cell;
  const cells = CELL_LENGTHS.some((length) => sameCell(length, cell)) ? CELL_LENGTHS : [cell, ...CELL_LENGTHS];
  const number = new Intl.NumberFormat(lang);

  const done = async () => {
    setTried(true);
    if (!draft.title.trim() || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onDone(draft);
    } catch (err) {
      console.error('[maps] Creating a drawing failed:', err instanceof Error ? err.name : 'unknown');
      setFailed(true);
      setBusy(false);
    }
  };
  const side = (label: string, name: 'width' | 'height') => (
    <div className="space-y-1.5">
      <span className="block text-sm font-semibold text-fg">{label}</span>
      <NumberStepper typeable label={label} decreaseLabel={t.less} increaseLabel={t.more} min={SIDE.least} max={SIDE.most} step={5} value={draft[name]} onChange={(value) => set({ [name]: value })} />
    </div>
  );
  return (
    <Dialog
      open
      size="lg"
      title={current ? (finished ? t.groundTitle : t.editTitle) : t.title}
      closeLabel={t.cancel}
      onClose={() => !busy && onClose()}
      footer={
        <>
          {!current && (
            <p className="mr-auto flex max-sm:w-full items-center gap-2 text-sm text-fg-secondary">
              <Icon name="eye-off" />
              {t.dmOnly}
            </p>
          )}
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" icon={current ? undefined : 'pencil'} busy={busy} onClick={() => void done()}>
            {current ? t.save : t.create}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {onWay && <WaysToMap lang={lang} value="draw" onChange={onWay} />}
        {!finished && <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t.name} value={draft.title} onChange={(title) => set({ title })} maxLength={MAP_LIMITS.title} error={tried && !draft.title.trim() ? t.nameRequired : null} required />
          <WorldPicker
            label={t.place}
            graph={graph}
            value={draft.placeId ?? null}
            onChange={(id) => set({ placeId: id ?? undefined })}
            kind="place"
            labels={dictionary.world}
            types={dictionary.codex.types}
            create={{ ...access, onCreated: reloadGraph }}
          />
          <FolderField lang={lang} value={draft.folder ?? ''} onChange={(folder) => set({ folder: folder || undefined })} items={items} />
        </div>}
        <Swatches lang={lang} label={t.ground} choices={GROUNDS} value={draft.ground} onChange={(ground) => set({ ground })} columns="grid-cols-4 sm:grid-cols-9" />
        <div>
          <p id={areaLabel} className="mb-2 text-sm font-semibold text-fg">
            {t.area}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-labelledby={areaLabel}>
            {[...AREA_NAMES, 'own' as const].map((name) => (
              <OptionCard
                key={name}
                title={t.areas[name]}
                description={name === 'own' ? t.ownText : formatLength(AREAS[name].width, AREAS[name].cell, lang)}
                checked={area === name}
                onSelect={() => {
                  setArea(name);
                  if (name !== 'own') set(AREAS[name]);
                }}
              />
            ))}
          </div>
        </div>
        {area === 'own' && (
          <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
            {side(t.width, 'width')}
            {side(t.height, 'height')}
            <SelectField
              className="min-w-36"
              label={t.cell}
              value={String(cells.findIndex((length) => sameCell(length, cell)))}
              options={cells.map((length, index) => ({ value: String(index), label: formatLength(1, length, lang) }))}
              onChange={(index) => set({ cell: cells[Number(index)] })}
            />
          </div>
        )}
        {/* Follows the size of the area until someone chooses */}
        <div className="realm-surface px-4 py-3">
          <Toggle label={t.travel} description={finished ? t.travelLater : t.travelText} checked={isForTravel({ ...draft, cell })} onChange={(travel) => set({ travel })} />
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <SegmentedControl
            label={t.grid}
            options={[
              { value: 'square', label: t.grids.square },
              { value: 'hex_point', label: t.grids.hex },
              { value: null, label: t.grids.none },
            ]}
            value={draft.grid?.shape ?? null}
            onChange={(shape) => set({ grid: shape === 'square' || shape === 'hex_point' ? { ...(draft.grid ?? NEW_GRID), shape } : null })}
          />
          <p className="min-w-0 flex-1 basis-60 text-sm text-fg-secondary">{formatMessage(t.summary, { across: number.format(draft.width), down: number.format(draft.height), length: formatLength(1, cell, lang) })}</p>
        </div>
        {current && (draft.width < current.width || draft.height < current.height) && <Alert tone="info">{t.cut}</Alert>}
        {failed && <Alert tone="danger">{t.failed}</Alert>}
      </div>
    </Dialog>
  );
}
