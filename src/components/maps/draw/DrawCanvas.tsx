/**
 * The canvas of the editor (plan 20261224_plan_map_drawing.md, step 6): the
 * painted drawing, the overlay of the tools, and what pointer, pen and keys do
 * to it. The keys draw too: the arrows move a cross, Enter presses and lets go.
 */
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import Alert from '../../base/Alert';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapDrawing';
import '../../../i18n/parts/maps';
import { NO_DRAFT, openHand, type Draft, type Hand, type ToolName, type ToolOptions } from '../../../lib/maps/drawing/hand';
import { outlinePoints, type CellPoint } from '../../../lib/maps/drawing/outline';
import { paintOverlay } from '../../../lib/maps/drawing/overlay';
import type { DrawingPart, PlacePart } from '../../../lib/maps/drawing/parts';
import { placesOf } from '../../../lib/maps/drawing/places';
import { AREAS, cellMetres, formatLength, nameSize, snappedTo } from '../../../lib/maps/drawing/measures';
import type { DrawingSettings } from '../../../lib/maps/drawing/settings';
import { boundsOf, type Bounds, type Picked } from '../../../lib/maps/drawing/shapes';
import { paintLabel, paintObject } from '../../../lib/maps/drawing/paint';
import { openTextures } from '../../../lib/maps/drawing/textures';
import { openDrawnTiles } from '../../../lib/maps/drawing/tiles';
import type { MapSize } from '../../../lib/maps/tiles';
import { inkScale } from '../../../lib/maps/view/names';
import type { WorldGraph } from '../../../lib/world';
import Icon from '../../base/Icon';
import { formatMessage } from '../../../lib/ui/format';
import MapZoom from '../MapZoom';
import { useCamera, type Frame, type MapSurface, type MapTool } from '../useCamera';

/** What the camera counts in one cell; at its closest a cell is four times as wide on the screen */
export const CELL = 64;
/** Painted tiles kept, 1 MB each */
const TILES_KEPT = { fine: 160, coarse: 70 } as const;
/** Height of the label with its distance to the edge */
const LABEL_PX = 48;
/** A finger hits less exactly than a mouse */
const REACH_PX = { fine: 9, coarse: 18 } as const;

interface DrawCanvasProps {
  lang: Locale;
  title: string;
  /** In cells times `CELL`; stays the same object while the map keeps its size */
  size: MapSize;
  settings: DrawingSettings;
  parts: readonly DrawingPart[];
  current: () => readonly DrawingPart[];
  /** Null: only looking */
  tool: ToolName | null;
  options: ToolOptions;
  picked: Picked | null;
  onPicked: (picked: Picked | null) => void;
  onDone: (changed: readonly DrawingPart[], removed: readonly string[]) => void;
  onFull: () => void;
  /** Something is half drawn, or not any more */
  onBegun: (begun: boolean) => void;
  graph: WorldGraph | null;
  hand: RefObject<Hand | null>;
  /** Brings a point in cells onto the screen */
  look: RefObject<((point: CellPoint) => void) | null>;
}

/** A spot in the layer of the names, as in MapView.tsx */
const placed = ({ x, y }: CellPoint): string => `translate(calc(${x * CELL}px * var(--scale)), calc(${y * CELL}px * var(--scale)))`;
const inCells = ({ x, y }: CellPoint): CellPoint => ({ x: x / CELL, y: y / CELL });

/** A name or text being typed is taken over when its field loses the focus; one that vanishes first tells nobody */
export function endTyping(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

export default function DrawCanvas(props: DrawCanvasProps) {
  const { lang, title, size, settings, parts, tool, options, picked } = props;
  const t = getTranslations(lang).mapDrawing.canvas;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const label = useRef<HTMLParagraphElement>(null);
  const names = useRef<HTMLDivElement>(null);
  /** The place whose name was moved beside React */
  const pulled = useRef<PlacePart | null>(null);
  const [problem, setProblem] = useState(false);
  const [spoken, setSpoken] = useState('');
  const now = useRef(props);
  now.current = props;
  const scale = useRef(1);
  const cursor = useRef<CellPoint | null>(null);
  const redraw = useRef(() => {});
  /** The pointer is down and draws */
  const held = useRef(false);

  const { ground } = settings;
  const shape = settings.grid?.shape ?? null;
  const measureText = (measure: Draft['measure']): string => {
    if (!measure) return '';
    const cell = now.current.settings.cell ?? AREAS.house.cell;
    const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
    if ('length' in measure) return formatMessage(t.length, { cells: number.format(measure.length), measure: formatLength(measure.length, cell, lang) });
    return formatMessage(t.size, { across: number.format(measure.width), down: number.format(measure.height), width: formatLength(measure.width, cell, lang), height: formatLength(measure.height, cell, lang) });
  };

  const hand = useRef<Hand | null>(null);
  hand.current ??= openHand({
    tool: () => now.current.tool ?? 'select',
    options: () => now.current.options,
    parts: () => now.current.current(),
    chosen: () => now.current.picked,
    reach: () => REACH_PX[window.matchMedia('(pointer: coarse)').matches ? 'coarse' : 'fine'] / (scale.current * CELL),
    pixel: () => 1 / (scale.current * CELL),
    metres: () => cellMetres(now.current.settings.cell ?? AREAS.house.cell),
    nameSize: () => nameSize(now.current.settings),
    nameOf: (nodeId) => now.current.graph?.byId.get(nodeId)?.payload.title ?? null,
    random: Math.random,
    onGrid: (point) => snappedTo(now.current.settings.grid?.shape ?? 'square', point),
    id: () => crypto.randomUUID(),
    done: (changed, removed) => now.current.onDone(changed, removed),
    picked: (found) => now.current.onPicked(found),
    drawn: () => {
      redraw.current();
      now.current.onBegun(hand.current?.begun() ?? false);
    },
    full: () => now.current.onFull(),
  });
  props.hand.current = hand.current;

  /** What stands over the thing being drawn lets it shine through until the hand is lifted */
  const clearWay = (draft: Draft | null, view: Frame['view']) => {
    const box = root.current?.getBoundingClientRect();
    const spots = draft ? [...(draft.outline ? outlinePoints(draft.outline) : []), ...draft.way, ...(draft.ring ? [draft.ring] : []), ...(draft.ghost ? [draft.ghost] : [])] : [];
    const [xs, ys] = [spots.map(({ x }) => (x * CELL - view.x) * view.scale), spots.map(({ y }) => (y * CELL - view.y) * view.scale)];
    const [left, right, top, bottom] = [Math.min(...xs) - 12, Math.max(...xs) + 12, Math.min(...ys) - 12, Math.max(...ys) + 12];
    for (const panel of root.current?.parentElement?.querySelectorAll<HTMLElement>('.realm-map-corner') ?? []) {
      const rect = panel.getBoundingClientRect();
      const over = box !== undefined && spots.length > 0 && rect.left - box.left < right && rect.right - box.left > left && rect.top - box.top < bottom && rect.bottom - box.top > top;
      if (over !== 'aside' in panel.dataset) panel.toggleAttribute('data-aside', over);
    }
  };

  const nameAt = (id: string) => names.current?.querySelector<HTMLElement>(`[data-place="${CSS.escape(id)}"]`);
  /** Names lie on the canvas like on the finished map (MapView.tsx); one that is moved follows the hand at once */
  const layNames = ({ parts: drafted, ghost }: Draft, view: Frame['view']) => {
    const layer = names.current;
    if (!layer) return;
    layer.style.transform = `translate(${-view.x * view.scale}px, ${-view.y * view.scale}px)`;
    layer.style.setProperty('--scale', String(view.scale));
    const moving = ghost?.kind === 'place' ? ghost : (drafted.find((part) => part.kind === 'place') ?? null);
    const last = pulled.current;
    if (last && last.id !== moving?.id) {
      const back = now.current.current().find(({ id }) => id === last.id);
      const name = nameAt(last.id);
      if (name && back?.kind === 'place') name.style.transform = placed(back);
    }
    const name = moving && nameAt(moving.id);
    if (name) name.style.transform = placed(moving);
    pulled.current = moving;
    const next = layer.querySelector<HTMLElement>('[data-place="next"]');
    if (!next) return;
    next.hidden = ghost?.kind !== 'place' || Boolean(name);
    if (ghost?.kind === 'place') next.style.transform = placed(ghost);
  };

  const open = (request: () => void): MapSurface | null => {
    const context = canvas.current?.getContext('2d');
    if (!context) return null;
    setProblem(false);
    const [width, height] = [size.width / CELL, size.height / CELL];
    let shown = new Map<string, DrawingPart>();
    let below = now.current.settings.ground;
    const textures = openTextures(
      () => {
        tiles.refresh();
        request();
      },
      () => setProblem(true),
    );
    const sceneOf = (list: readonly DrawingPart[]) => ({ width, height, base: now.current.settings.ground, parts: list });
    const tiles = openDrawnTiles(sceneOf([]), textures.get, window.matchMedia('(pointer: coarse)').matches ? TILES_KEPT.coarse : TILES_KEPT.fine);
    /** Hands over what changed since the last picture: stored parts and what is being drawn */
    const sync = () => {
      const { parts: drafted, without } = hand.current?.draft() ?? NO_DRAFT;
      const next = new Map(now.current.current().map((part) => [part.id, part]));
      for (const id of without) next.delete(id);
      for (const part of drafted) next.set(part.id, part);
      const changed: Bounds[] = [];
      for (const [id, part] of next) {
        const before = shown.get(id);
        if (before === part) continue;
        // A growing stroke only paints its end
        if (before && part.kind === 'stroke' && before.kind === 'stroke' && before.points.length > 2 && part.points.length >= before.points.length && before.points.at(-1) === part.points[before.points.length - 1] && before.cuts === part.cuts) {
          changed.push(boundsOf({ ...part, points: part.points.slice(before.points.length - 2) }));
          continue;
        }
        if (before) changed.push(boundsOf(before));
        changed.push(boundsOf(part));
      }
      for (const [id, part] of shown) if (!next.has(id)) changed.push(boundsOf(part));
      shown = next;
      const { ground } = now.current.settings;
      if (changed.length > 0 || ground !== below) tiles.show(sceneOf([...next.values()]), ground === below ? changed : 'all');
      below = ground;
      request();
    };
    redraw.current = sync;
    sync();
    return {
      draw: ({ view, ratio }: Frame) => {
        scale.current = view.scale;
        const surface = context.canvas;
        const [across, down] = [Math.round(view.width * ratio), Math.round(view.height * ratio)];
        if (surface.width !== across || surface.height !== down) Object.assign(surface, { width: across, height: down });
        context.clearRect(0, 0, across, down);
        const part = { ...inCells(view), scale: view.scale * CELL * ratio };
        if (!tiles.draw(context, part)) request();
        const draft = hand.current?.draft() ?? NO_DRAFT;
        if (draft.ghost) {
          context.save();
          context.globalAlpha = 0.75;
          if (draft.ghost.kind === 'object') paintObject(context, part, draft.ghost, textures.get);
          else if (draft.ghost.kind === 'label') paintLabel(context, part, draft.ghost, textures.get);
          context.restore();
        }
        paintOverlay(context, { width, height, grid: now.current.settings.grid?.shape ?? null, parts: now.current.current(), picked: now.current.picked, draft, cursor: cursor.current }, { ...part, ratio });
        layNames(draft, view);
        clearWay(held.current ? draft : null, view);
        const text = measureText(draft.measure);
        if (!label.current) return;
        label.current.hidden = text === '';
        if (text === '') return;
        if (label.current.textContent !== text) label.current.textContent = text;
        // Below what is being drawn
        const points = draft.outline ? outlinePoints(draft.outline) : draft.way.slice(-1);
        const [xs, ys] = [points.map((point) => point.x), points.map((point) => point.y)];
        const onScreen = (y: number) => (y * CELL - view.y) * view.scale;
        const [half, below] = [label.current.offsetWidth / 2 + 8, onScreen(Math.max(...ys)) + 14];
        const x = (((Math.min(...xs) + Math.max(...xs)) / 2) * CELL - view.x) * view.scale;
        const lowest = view.height - LABEL_PX;
        // At the lower edge it stands above, and it never leaves the screen
        const y = below <= lowest ? below : Math.max(8, Math.min(lowest, onScreen(Math.min(...ys)) - LABEL_PX));
        label.current.style.transform = `translate(${Math.min(view.width - half, Math.max(half, x))}px, ${y}px) translateX(-50%)`;
      },
      close: () => {
        redraw.current = () => {};
        textures.close();
      },
    };
  };

  /** The keys: arrows and Enter draw, everything else stays with the camera */
  const pressed = useRef(false);
  const key = (event: KeyboardEvent): boolean => {
    const [active, drawing] = [now.current.tool, hand.current];
    if (active === null || !drawing) return false;
    if (event.key === 'Backspace') return drawing.back();
    const ways: Partial<Record<string, [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const way = ways[event.key];
    const byCorner = active === 'wall' || active === 'door' || active === 'object' || active === 'label' || active === 'place' || (active === 'room' && now.current.options.room.shape === 'polygon');
    if (way) {
      const middle = camera.controls.pointAt();
      const from = cursor.current ?? (middle ? { x: Math.round(middle.x / CELL), y: Math.round(middle.y / CELL) } : { x: 0, y: 0 });
      const step = event.shiftKey ? 0.25 : 1;
      const next = { x: Math.min(size.width / CELL, Math.max(0, from.x + way[0] * step)), y: Math.min(size.height / CELL, Math.max(0, from.y + way[1] * step)) };
      cursor.current = next;
      if (pressed.current) drawing.move([next]);
      else drawing.hover(next);
      camera.controls.show({ x: next.x * CELL, y: next.y * CELL });
      setSpoken(measureText(drawing.draft().measure) || formatMessage(t.cursor, { x: new Intl.NumberFormat(lang).format(next.x), y: new Intl.NumberFormat(lang).format(next.y) }));
      redraw.current();
      return true;
    }
    if (event.key === 'Enter') {
      if (event.shiftKey) return drawing.finish();
      if (!cursor.current) return drawing.finish();
      if (pressed.current) {
        pressed.current = false;
        drawing.up();
        setSpoken(t.set);
      } else {
        const used = drawing.down(cursor.current);
        if (byCorner) drawing.up();
        else pressed.current = used;
      }
      redraw.current();
      return true;
    }
    return false;
  };

  const byPointer = () => {
    pressed.current = false;
    cursor.current = null;
  };
  const mapTool = useRef<MapTool | null>(null);
  mapTool.current =
    tool === null
      ? null
      : {
          down: (point) => {
            byPointer();
            // Picking something else takes the field away before the press moves the focus
            endTyping();
            held.current = hand.current?.down(inCells(point)) ?? false;
            return held.current;
          },
          move: (points) => hand.current?.move(points.map(inCells)),
          up: () => {
            held.current = false;
            hand.current?.up();
          },
          cancel: () => {
            held.current = false;
            hand.current?.cancel();
          },
          hover: (point) => {
            if (point) byPointer();
            if (cursor.current === null) hand.current?.hover(point && inCells(point));
          },
          key,
        };
  const camera = useCamera({ id: size, size }, root, open, mapTool);
  props.look.current = ({ x, y }) => camera.controls.show({ x: x * CELL, y: y * CELL });

  // What the panel, undo and others changed
  useEffect(() => redraw.current(), [parts, picked, ground, shape]);
  const { object, label: writing, place: next } = options;
  useEffect(() => void hand.current?.again(), [object, writing, next]);
  // A half drawn thing belongs to the tool it was begun with; what is worth keeping DrawPage has stored before
  const roomShape = options.room.shape;
  useEffect(() => {
    pressed.current = false;
    hand.current?.cancel();
  }, [tool, roomShape]);

  const name = (nodeId: string, id: string, at: CellPoint | null) => {
    const node = props.graph?.byId.get(nodeId);
    return (
      node && (
        <span key={id} data-place={id} className="realm-map-place" data-picked={picked?.id === id ? '' : undefined} hidden={at === null} style={at ? { transform: placed(at) } : undefined}>
          <span className="realm-map-name">
            {node.visibility !== 'party' && (
              <>
                <Icon name="eye-off" className="realm-map-name__hidden" />
                <span className="sr-only">{t.hiddenPlace} </span>
              </>
            )}
            {node.payload.title}
          </span>
        </span>
      )
    );
  };
  return (
    <>
      <div
        ref={root}
        className="realm-map__screen realm-draw__screen"
        data-tool={tool ?? undefined}
        role="application"
        aria-label={formatMessage(t.label, { title })}
        aria-describedby="realm-draw-keys"
        // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- the map itself is drawn on with the keys (role application)
        tabIndex={0}
      >
        <canvas ref={canvas} className="realm-map__canvas" aria-hidden="true" />
        <div ref={names} className="realm-map__layer realm-draw__names" style={{ '--ink': inkScale(size) } as CSSProperties}>
          {placesOf(parts).map((part) => name(part.nodeId, part.id, part))}
          {next.nodeId !== null && name(next.nodeId, 'next', null)}
        </div>
        <p ref={label} className="realm-draw__measure" hidden />
      </div>
      <p id="realm-draw-keys" className="sr-only">
        {t.keys}
      </p>
      <p className="sr-only" role="status">
        {spoken}
      </p>
      {problem && (
        <div className="realm-map__notes">
          <Alert tone="warning">{t.materialMissing}</Alert>
        </div>
      )}
      <MapZoom lang={lang} controls={camera.controls}>
        <img src="/maps/compass.webp" width="88" height="88" className="realm-map__compass" alt={getTranslations(lang).maps.view.compass} />
      </MapZoom>
    </>
  );
}
