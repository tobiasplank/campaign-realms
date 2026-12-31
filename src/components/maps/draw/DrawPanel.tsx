/** What the chosen tool or the picked part can be set to (plan 20261224_plan_map_drawing.md, step 6). */
import { useEffect, useState } from 'react';
import Button from '../../base/Button';
import SegmentedControl from '../../base/SegmentedControl';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapDrawing';
import { ROOM_SHAPES, type ToolName, type ToolOptions } from '../../../lib/maps/drawing/hand';
import { materialsFor } from '../../../lib/maps/drawing/materials';
import { DRAWING_LIMITS, OPENING_KINDS, type DrawingPart, type LinePart, type RoomOpening, type RoomPart } from '../../../lib/maps/drawing/parts';
import type { DrawingSettings } from '../../../lib/maps/drawing/settings';
import { isThing, type Picked } from '../../../lib/maps/drawing/shapes';
import { AREAS, formatLength } from '../../../lib/maps/drawing/measures';
import { LabelTool, ObjectPicker, ThingFields } from './ObjectFields';
import { PlacePicked, PlaceTool, type PlaceWorld } from './PlaceFields';
import { placesHeldBack } from '../../../lib/maps/drawing/visible';
import Slider from './Slider';
import Swatches from './Swatches';
import Switches from './Switches';
import type { DrawingInHand } from './useDrawing';

const GROUNDS = materialsFor('ground');
const FLOORS = materialsFor('floor');
const WALLS = materialsFor('wall');
const WATERS = materialsFor('water');
/** Cells */
const WIDTHS = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20];
/** Percent */
const SHARES = Array.from({ length: 11 }, (_, index) => index * 10);
const percentIn = (lang: Locale, value: number) => new Intl.NumberFormat(lang, { style: 'percent' }).format(value / 100);

interface DrawPanelProps {
  lang: Locale;
  tool: ToolName;
  options: ToolOptions;
  onOptions: (options: ToolOptions) => void;
  settings: DrawingSettings;
  drawing: DrawingInHand;
  picked: Picked | null;
  onRemove: () => void;
  onChange: (part: DrawingPart) => void;
  /** A text is typed that `onChange` doesn't know yet */
  onTyping: (typing: boolean) => void;
  onHide: (of: string, on: boolean) => void;
  onCopy: () => void;
  world: PlaceWorld;
}

export default function DrawPanel({ lang, tool, options, onOptions, settings, drawing, picked, onRemove, onChange, onTyping, onHide, onCopy, world }: DrawPanelProps) {
  const t = getTranslations(lang).mapDrawing;
  const { grid } = settings;
  const cell = settings.cell ?? AREAS.house.cell;
  const percent = (value: number) => percentIn(lang, value);
  const long = (cells: number) => formatLength(cells, cell, lang);
  const set = <K extends keyof ToolOptions>(name: K, change: Partial<ToolOptions[K]>) => onOptions({ ...options, [name]: Object.assign({}, options[name], change) });
  const snapObjects = grid && <Toggle label={t.panel.snap} checked={options.snapObjects} onChange={(on) => onOptions({ ...options, snapObjects: on })} />;
  const snap = grid && (
    <Switches>
      <Toggle label={t.panel.snap} checked={options.snap} onChange={(on) => onOptions({ ...options, snap: on })} />
    </Switches>
  );
  const kinds = OPENING_KINDS.map((kind) => ({ value: kind, label: t.openings[kind] })).sort((a, b) => ORDER.indexOf(a.value) - ORDER.indexOf(b.value));

  const part = picked && drawing.parts.find(({ id }) => id === picked.id);
  if (tool === 'select' || tool === 'door') {
    const opening = part?.kind === 'room' ? part.openings.find(({ id }) => id === picked?.opening) : undefined;
    if (part?.kind === 'room' && opening) {
      return (
        <OpeningFields hint={t.panel.secretDoor} secretLabel={t.panel.secret} secret={opening.secret ?? false} onHide={(on) => onHide(opening.id, on)} remove={t.panel.remove} onRemove={onRemove}>
          <SegmentedControl label={t.panel.kind} options={kinds} value={opening.kind} onChange={(kind) => onChange({ ...part, openings: part.openings.map((other) => (other.id === opening.id ? { ...other, kind } : other)) })} />
        </OpeningFields>
      );
    }
    if (tool === 'door') {
      return (
        <>
          <SegmentedControl label={t.panel.kind} options={kinds} value={options.door.kind} onChange={(kind) => set('door', { kind })} />
          <p className="text-sm text-fg-secondary">{t.panel.doorHint}</p>
          {snap}
        </>
      );
    }
    if (part?.kind === 'room') return <RoomFields key={part.id} {...{ lang, part, onChange, onTyping, onHide, onRemove }} />;
    if (part?.kind === 'place') {
      return (
        <PlacePicked lang={lang} graph={world.graph} nodeId={part.nodeId} held={placesHeldBack(drawing.parts).has(part.nodeId)} onRemove={onRemove}>
          {snapObjects}
        </PlacePicked>
      );
    }
    if (part && isThing(part)) {
      return (
        <ThingFields key={part.id} {...{ lang, part, settings, onChange, onTyping, onCopy, onRemove }} others={drawing.parts} onHide={(on) => onHide(part.id, on)}>
          {snapObjects}
        </ThingFields>
      );
    }
    if (part?.kind === 'line') {
      return (
        <OpeningFields hint={t.panel.secretPart} secretLabel={t.panel.secret} secret={part.secret ?? false} onHide={(on) => onHide(part.id, on)} remove={t.panel.remove} onRemove={onRemove}>
          <Swatches lang={lang} label={t.panel.material} choices={part.line === 'wall' ? WALLS : part.line === 'river' ? WATERS : GROUNDS} value={part.material} onChange={(material) => onChange({ ...part, material } satisfies LinePart)} />
          {part.line !== 'wall' && <Slider label={t.panel.width} steps={WIDTHS} value={part.width} text={long} onChange={(width) => onChange({ ...part, width } satisfies LinePart)} />}
        </OpeningFields>
      );
    }
    if (part?.kind === 'area') {
      return (
        <OpeningFields hint={t.panel.secretPart} secretLabel={t.panel.secret} secret={part.secret ?? false} onHide={(on) => onHide(part.id, on)} remove={t.panel.remove} onRemove={onRemove}>
          <Swatches lang={lang} label={t.panel.material} choices={WATERS} value={part.material} onChange={(material) => onChange({ ...part, material })} />
        </OpeningFields>
      );
    }
    return (
      <>
        <p className="text-sm text-fg-secondary">{t.panel.selectHint}</p>
        {snap}
      </>
    );
  }
  if (tool === 'ground') {
    const { way, material, width, opacity, soft } = options.ground;
    return (
      <>
        <SegmentedControl
          label={t.panel.way}
          options={[
            { value: 'brush', label: t.panel.brush },
            { value: 'free', label: t.panel.area },
          ]}
          value={way}
          onChange={(next) => set('ground', { way: next })}
        />
        <Swatches lang={lang} label={t.panel.material} choices={GROUNDS} value={material} onChange={(id) => set('ground', { material: id })} />
        {way === 'brush' && (
          <>
            <Slider label={t.panel.brushSize} steps={WIDTHS} value={width} text={long} onChange={(value) => set('ground', { width: value })} />
            <Slider label={t.panel.opacity} steps={SHARES.slice(1)} value={opacity} text={percent} onChange={(value) => set('ground', { opacity: value })} />
          </>
        )}
        <Slider label={t.panel.soft} steps={SHARES} value={soft} text={percent} onChange={(value) => set('ground', { soft: value })} />
      </>
    );
  }
  if (tool === 'water') {
    const { way, material, width } = options.water;
    return (
      <>
        <SegmentedControl
          label={t.panel.kind}
          options={[
            { value: 'river', label: t.panel.river },
            { value: 'lake', label: t.panel.lake },
          ]}
          value={way}
          onChange={(next) => set('water', { way: next })}
        />
        {way === 'lake' && <p className="text-sm text-fg-secondary">{t.panel.lakeHint}</p>}
        <Swatches lang={lang} label={t.panel.material} choices={WATERS} value={material} onChange={(id) => set('water', { material: id })} />
        {way === 'river' && <Slider label={t.panel.width} steps={WIDTHS} value={width} text={long} onChange={(value) => set('water', { width: value })} />}
      </>
    );
  }
  if (tool === 'path') {
    const { line, material, width } = options.path;
    return (
      <>
        <SegmentedControl
          label={t.panel.kind}
          options={[
            { value: 'path', label: t.panel.path },
            { value: 'road', label: t.panel.road },
          ]}
          value={line}
          onChange={(next) => set('path', next === 'road' ? { line: next, material: 'cobbles@1', width: 2 } : { line: next, material: 'earth@1', width: 1.5 })}
        />
        <Swatches lang={lang} label={t.panel.material} choices={GROUNDS} value={material} onChange={(id) => set('path', { material: id })} />
        <Slider label={t.panel.width} steps={WIDTHS} value={width} text={long} onChange={(value) => set('path', { width: value })} />
      </>
    );
  }
  if (tool === 'room') {
    const { shape, wall, floor, decay } = options.room;
    return (
      <>
        <SegmentedControl label={t.panel.shape} options={ROOM_SHAPES.map((value) => ({ value, label: t.shapes[value] }))} value={shape} onChange={(next) => set('room', { shape: next })} />
        {shape === 'polygon' && <p className="text-sm text-fg-secondary">{t.panel.polygonHint}</p>}
        <Swatches lang={lang} label={t.panel.walls} choices={WALLS} value={wall} onChange={(id) => set('room', { wall: id })} />
        <Swatches lang={lang} label={t.panel.floor} choices={FLOORS} value={floor} onChange={(id) => set('room', { floor: id })} />
        <Slider label={t.panel.decay} steps={SHARES} value={decay} text={percent} onChange={(value) => set('room', { decay: value })} />
        {shape !== 'free' && snap}
      </>
    );
  }
  if (tool === 'object') {
    return (
      <ObjectPicker lang={lang} value={options.object} onChange={(change) => set('object', change)}>
        {snapObjects}
      </ObjectPicker>
    );
  }
  if (tool === 'label') {
    return (
      <LabelTool lang={lang} value={options.label} onChange={(change) => set('label', change)}>
        {snapObjects}
      </LabelTool>
    );
  }
  if (tool === 'place') {
    return (
      <PlaceTool lang={lang} {...world} value={options.place.nodeId} onChange={(nodeId) => set('place', { nodeId })}>
        {snapObjects}
      </PlaceTool>
    );
  }
  if (tool === 'wall') {
    return (
      <>
        <p className="text-sm text-fg-secondary">{t.panel.wallHint}</p>
        <Swatches lang={lang} label={t.panel.walls} choices={WALLS} value={options.wall.material} onChange={(id) => set('wall', { material: id })} />
        {snap}
      </>
    );
  }
  return (
    <>
      <p className="text-sm text-fg-secondary">{t.panel.eraseHint}</p>
      <Slider label={t.panel.eraserSize} steps={WIDTHS} value={options.erase.width} text={long} onChange={(width) => set('erase', { width })} />
      <Slider label={t.panel.soft} steps={SHARES} value={options.erase.soft} text={percent} onChange={(soft) => set('erase', { soft })} />
    </>
  );
}

/** As people ask for them, not as the parser lists them */
const ORDER: readonly RoomOpening['kind'][] = ['door', 'gate', 'window', 'passage'];

interface OpeningFieldsProps {
  hint: string;
  secretLabel: string;
  secret: boolean;
  onHide: (on: boolean) => void;
  remove: string;
  onRemove: () => void;
  children: React.ReactNode;
}

/** What a picked thing is, whether players see it, and deleting it */
function OpeningFields({ hint, secretLabel, secret, onHide, remove, onRemove, children }: OpeningFieldsProps) {
  return (
    <>
      {children}
      <Switches>
        <Toggle label={secretLabel} description={hint} checked={secret} onChange={onHide} />
      </Switches>
      <div>
        <Button variant="danger" icon="trash" onClick={onRemove}>
          {remove}
        </Button>
      </div>
    </>
  );
}

function RoomFields({ lang, part, onChange, onTyping, onHide, onRemove }: Pick<DrawPanelProps, 'lang' | 'onChange' | 'onTyping' | 'onHide' | 'onRemove'> & { part: RoomPart }) {
  const t = getTranslations(lang).mapDrawing;
  const [name, setName] = useState(part.name);
  useEffect(() => setName(part.name), [part.name]);
  // One step for undo, not one for every letter
  const typed = name.trim() !== part.name;
  const store = () => typed && onChange({ ...part, name });
  useEffect(() => {
    onTyping(typed);
    return () => onTyping(false);
  }, [typed, onTyping]);
  return (
    <OpeningFields hint={t.panel.secretRoom} secretLabel={t.panel.secret} secret={part.secret ?? false} onHide={(on) => onHide(part.id, on)} remove={t.panel.remove} onRemove={onRemove}>
      <div onBlur={store} onKeyDown={(event) => event.key === 'Enter' && store()} role="presentation">
        <TextField label={t.panel.name} value={name} maxLength={DRAWING_LIMITS.name} onChange={setName} />
      </div>
      <Swatches lang={lang} label={t.panel.walls} choices={WALLS} value={part.wall} onChange={(wall) => onChange({ ...part, wall })} />
      <Swatches lang={lang} label={t.panel.floor} choices={FLOORS} value={part.floor} onChange={(floor) => onChange({ ...part, floor })} />
      <Slider label={t.panel.decay} steps={SHARES} value={part.decay} text={(value) => percentIn(lang, value)} onChange={(decay) => onChange({ ...part, decay })} />
    </OpeningFields>
  );
}
