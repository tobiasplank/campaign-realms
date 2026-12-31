/** One road in the hands of a DM role: what it is, how long it is, who sees it (plan 10). Every change is stored at once. */
import { useEffect, useState } from 'react';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import NumberField from '../../base/NumberField';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapRoads';
import '../../../i18n/parts/maps';
import { TERRAINS, USUAL_CURRENT } from '../../../lib/rules/srd521/travel';
import { formatLength } from '../../../lib/maps/drawing/measures';
import { lengthFrom, typedLength } from '../../../lib/maps/measure';
import { hideLine, isWaterway, ROAD_KINDS, ROAD_LIMITS, showLine, type RoadLine } from '../../../lib/maps/network/roads';
import { milesAlong, type MapScale } from '../../../lib/maps/network/route';
import { formatMessage } from '../../../lib/ui/format';
import { unitSystemFor } from '../../../lib/ui/units';
import { MapPanel, MapRow } from '../MapPage';
import { crossingsWith, sameCrossing } from './crossings';
import { milesText, roadName } from './roadTexts';
import { withLine, type Roads } from './useRoads';

interface RoadPanelProps {
  lang: Locale;
  roads: Roads;
  line: RoadLine;
  scale: MapScale | null;
  busy: boolean;
  onClose: () => void;
}

const CURRENTS = [1, USUAL_CURRENT, 5] as const;

export default function RoadPanel({ lang, roads: { roads, store, setMode }, line, scale, busy, onClose }: RoadPanelProps) {
  const { mapRoads: all, maps } = getTranslations(lang);
  const t = all.road;
  const secret = roads.hidden.has(line.id);
  const length = (miles: number) => typedLength({ value: miles, unit: 'mi' }, lang).typed;
  const [name, setName] = useState(line.name ?? '');
  const [typed, setTyped] = useState<number | null>(line.miles === undefined ? null : length(line.miles));
  useEffect(() => setName(line.name ?? ''), [line.name]);
  const change = (next: (line: RoadLine) => RoadLine) => void store(withLine(line.id, next), t.stored);
  const crossings = crossingsWith(line, roads);

  const saveName = () => {
    const wanted = name.trim();
    if (wanted !== (line.name ?? '')) change(({ name: _name, ...rest }) => (wanted ? { ...rest, name: wanted } : rest));
  };
  const saveLength = () => {
    const cell = typed === null ? null : lengthFrom(typed, true, lang);
    // What can't be a length stays in the field and changes nothing
    if (typed === null ? line.miles === undefined : cell === null || (line.miles !== undefined && length(line.miles) === typed)) return;
    change(({ miles: _miles, ...rest }) => (cell ? { ...rest, miles: Math.min(ROAD_LIMITS.miles, cell.value) } : rest));
  };
  const setKind = (kind: RoadLine['kind']) => {
    if (kind === line.kind) return;
    change(({ terrain, current, ...rest }) => ({ ...rest, kind, own: true, ...(isWaterway(kind) ? {} : { terrain: terrain ?? 'grassland' }), ...(kind === 'river' && current ? { current } : {}) }));
  };
  const setSecret = async (on: boolean) => {
    if (on) return void store((now) => hideLine(now, line.id), t.hiddenNow);
    // The same road goes on under the id players get
    let id = line.id;
    if (await store((now) => showLine(now, line.id, () => (id = crypto.randomUUID())), t.shown)) setMode({ kind: 'road', id });
  };
  const setBridge = (number: number, on: boolean) => {
    const { other, x, y, bridge } = crossings[number];
    void store((now) => ({ ...now, bridges: on ? [...now.bridges, { lines: [line.id, other.id], x, y }] : now.bridges.filter((one) => !bridge || !sameCrossing(one, bridge)) }), t.stored);
  };
  const remove = async () => {
    if (await store((now) => ({ ...now, lines: now.lines.filter(({ id }) => id !== line.id), bridges: now.bridges.filter(({ lines }) => !lines.includes(line.id)) }), t.removed)) setMode({ kind: 'list', picked: null });
  };
  const currents = line.current !== undefined && !CURRENTS.some((one) => one === line.current) ? [...CURRENTS, line.current].sort((a, b) => a - b) : CURRENTS;
  return (
    <MapPanel title={roadName(line, lang)} closeLabel={all.close} onClose={onClose} id={`road-${line.id}`}>
      <Button variant="ghost" size="sm" icon="arrow-left" className="self-start justify-self-start" onClick={() => setMode({ kind: 'list', picked: null })}>
        {t.back}
      </Button>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          saveName();
        }}
        onBlur={saveName}
      >
        <TextField label={t.name} value={name} maxLength={ROAD_LIMITS.name} hint={t.nameHint} onChange={setName} />
      </form>
      <SegmentedControl label={t.kind} value={line.kind} onChange={setKind} options={ROAD_KINDS.map((kind) => ({ value: kind, label: all.kinds[kind] }))} />
      {line.terrain && <SelectField label={t.terrain} value={line.terrain} options={TERRAINS.map((terrain) => ({ value: terrain, label: all.terrains[terrain] }))} hint={t.terrainHint} onChange={(terrain) => change((now) => ({ ...now, terrain }))} />}
      {line.kind === 'river' && (
        <div className="space-y-2">
          <SelectField
            label={t.current}
            value={String(line.current ?? 0)}
            options={[{ value: '0', label: t.still }, ...currents.map((miles) => ({ value: String(miles), label: formatMessage(t.perHour, { length: formatLength(miles, { value: 1, unit: 'mi' }, lang) }) }))]}
            onChange={(value) => change(({ current: _current, ...rest }) => (Number(value) > 0 ? { ...rest, current: Number(value) } : rest))}
          />
          {line.current && (
            <div className="flex flex-wrap items-center justify-between gap-x-4">
              <p className="text-sm text-fg-secondary">{t.flow}</p>
              <Button variant="ghost" size="sm" icon="swap" onClick={() => change((now) => ({ ...now, own: true, points: [...now.points].reverse() }))}>
                {t.turn}
              </Button>
            </div>
          )}
        </div>
      )}
      <form
        className="space-y-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          saveLength();
        }}
        onBlur={saveLength}
      >
        <p className="realm-field-label">{t.length}</p>
        <p className="text-fg">{scale ? formatMessage(t.onMap, { length: milesText(milesAlong(scale, line.points), lang) }) : t.noScale}</p>
        <NumberField className="max-w-40" label={t.own} unit={unitSystemFor(lang) === 'metric' ? maps.grid.kilometres : maps.grid.miles} value={typed} min={0} step={0.01} optional hint={t.ownHint} onChange={setTyped} />
      </form>
      <div className="realm-surface realm-list-rule px-4">
        <div className="py-3">
          <Toggle label={t.hidden} description={t.hiddenHint} checked={secret} onChange={(on) => void setSecret(on)} />
        </div>
        <div className="py-3">
          <Toggle
            label={t.always}
            description={t.alwaysHint}
            checked={line.always === true}
            onChange={(on) => change(({ always: _always, ...rest }) => (on ? { ...rest, always: true } : rest))}
          />
        </div>
        <MapRow icon="pencil" title={t.course} line={t.courseText} onClick={() => setMode({ kind: 'course', id: line.id, points: line.points, picked: null })} />
      </div>
      {crossings.length > 0 && (
        <section className="space-y-2">
          <h3 className="realm-field-label">{t.crossings}</h3>
          <div className="realm-surface realm-list-rule px-4">
            {crossings.map(({ other, bridge }, index) => (
              <div key={`${other.id} ${index}`} className="py-3">
                <Toggle label={formatMessage(t.bridge, { number: index + 1, name: roadName(other, lang) })} checked={bridge !== null} onChange={(on) => setBridge(index, on)} />
              </div>
            ))}
          </div>
          <p className="text-2xs text-fg-muted">{t.crossingsHint}</p>
        </section>
      )}
      <ConfirmButton variant="danger" size="md" icon="trash" confirmLabel={t.removeSure} disabled={busy} className="self-start justify-self-start" onConfirm={remove}>
        {t.remove}
      </ConfirmButton>
    </MapPanel>
  );
}
