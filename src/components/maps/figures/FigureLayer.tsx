/**
 * The figures on an open map (plan 20261227_plan_map_figures.md, sections 2
 * and 3): round pictures over the canvas, dragged with the mouse, with a
 * finger after a tap, or moved with the arrow keys. A dashed way shows how
 * far. Nothing is stored before a figure is put down.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import Icon from '../../base/Icon';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapFigures';
import { apart, nameSpots, type DrawnFigure, type NameSpot } from '../../../lib/maps/figures/look';
import { figureWidth, landing } from '../../../lib/maps/figures/spots';
import { calledIn, shortNames, type Token } from '../../../lib/maps/figures/token';
import { cellHeight, type Point } from '../../../lib/maps/grid';
import type { MapGridSettings } from '../../../lib/maps/map';
import { mapIcon } from '../../../lib/icons/maps';
import type { Fighter, FighterRing } from '../../../lib/maps/figures/fight';
import { cellsAlong, type CellScale } from '../../../lib/maps/measure';
import type { MapSize, MapView } from '../../../lib/maps/tiles';
import { formatMessage } from '../../../lib/ui/format';
import { measured } from '../MeasureBar';
import { useUnveiling } from '../../encounters/useUnveiling';
import type { MapControls } from '../useCamera';
import type { Face } from './useFaces';
import FigureFace from './FigureFace';
import { healthText, stateTexts, turnText } from './fighterTexts';

export type FigureToken = Token<Face>;

export interface FigureMove {
  token: FigureToken;
  to: Point;
}

interface FigureLayerProps {
  lang: Locale;
  tokens: readonly FigureToken[];
  size: MapSize;
  /** The grid the reader sees; figures land in its cells */
  grid: MapGridSettings | null;
  cell: CellScale | null;
  /** Pixels a cell counts without a grid */
  bare: number;
  /** Sizes follow the grid also where the reader doesn't see it */
  sized: MapGridSettings | null;
  controls: MapControls;
  /** A fight runs here: a player's map opens with their own figure clear of the bars */
  fighting?: boolean;
  /** Figure whose window is open */
  open: string | null;
  chosen: ReadonlySet<string>;
  /** Every click chooses, instead of opening the window */
  choosing: boolean;
  /** Missing where figures only show, such as under the fog tools */
  onOpen?: (key: string) => void;
  onChoose?: (key: string) => void;
  onMove?: (moves: FigureMove[]) => void;
}

/** A pointer that moved less still clicks */
const CLICK_PX = 5;
/** The name of the map and the bar of the fight, as high as on phones */
const FIGHT_ROOM = { top: 140, bottom: 220 } as const;
const KEYS: Partial<Record<string, Point>> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

/** Figures on their way, not yet put down */
interface Going {
  lead: string;
  /** Where the lead stands now */
  to: Point;
  keys: ReadonlySet<string>;
  by: 'pointer' | 'keyboard';
}

const place = ({ x, y }: Point, width: number) => ({ '--x': x, '--y': y, '--w': width }) as CSSProperties;

/** Memoized: the map renders with every step of the zoom */
export default memo(function FigureLayer({ lang, tokens, size, grid, cell, bare, sized, controls, fighting = false, open, chosen, choosing, onOpen, onChoose, onMove }: FigureLayerProps) {
  const t = getTranslations(lang).mapFigures;
  const [going, setGoing] = useState<Going | null>(null);
  const held = useRef<{ token: FigureToken; offset: Point; at: Point; moved: boolean } | null>(null);
  /** The click after a drag belongs to the drag */
  const dragged = useRef(false);
  const widthOf = (token: FigureToken) => figureWidth(sized, bare, token.size);
  // Large ones lie below small ones, so that none is hidden
  const ordered = useMemo(() => [...tokens].sort((one, other) => figureWidth(null, 1, other.size) - figureWidth(null, 1, one.size)), [tokens]);
  const drawn = useMemo(() => apart(ordered, (token) => figureWidth(sized, bare, token.size)), [ordered, sized, bare]);

  const within = ({ x, y }: Point): Point => ({ x: Math.min(size.width, Math.max(0, x)), y: Math.min(size.height, Math.max(0, y)) });
  const lands = (token: FigureToken, at: Point) => within(landing(grid, token.size, within(at)));
  const lead = going && tokens.find(({ key }) => key === going.lead);
  /** All that go along, keeping their places to each other */
  const movesTo = (from: FigureToken, to: Point, keys: ReadonlySet<string>): FigureMove[] =>
    tokens.flatMap((token) => (token.key === from.key ? [{ token, to }] : keys.has(token.key) && token.movable ? [{ token, to: lands(token, { x: token.x + to.x - from.x, y: token.y + to.y - from.y }) }] : []));
  const under = new Map(going && lead ? movesTo(lead, going.to, going.keys).map(({ token, to }) => [token.key, to]) : []);
  /** On its way a figure has its whole size, on a shared spot it stands smaller beside the others */
  const shownAt = (token: FigureToken): DrawnFigure => {
    const to = under.get(token.key);
    return (!to && drawn.get(token)) || { x: (to ?? token).x, y: (to ?? token).y, width: widthOf(token) };
  };
  const length = going && lead && grid ? measured(lang, cellsAlong(grid, [lead, going.to], 'grid'), cell) : null;

  const tokenOf = (target: EventTarget): FigureToken | undefined => {
    const key = target instanceof Element ? target.closest<HTMLElement>('[data-figure]')?.dataset.figure : undefined;
    return key === undefined ? undefined : tokens.find((token) => token.key === key);
  };
  const along = (token: FigureToken): ReadonlySet<string> => (chosen.has(token.key) ? chosen : new Set([token.key]));
  const putDown = () => {
    if (going && lead) {
      const moves = movesTo(lead, going.to, going.keys).filter(({ token, to }) => token.x !== to.x || token.y !== to.y);
      if (moves.length > 0) onMove?.(moves);
    }
    setGoing(null);
  };

  const down = (event: PointerEvent) => {
    dragged.current = false;
    const token = tokenOf(event.target);
    // A finger moves the map until the figure under it was tapped
    if (!token?.movable || !onMove || event.button !== 0 || !(event.target instanceof Element) || (event.pointerType === 'touch' && open !== token.key && !chosen.has(token.key))) return;
    const at = controls.pointAt(event, true);
    if (!at) return;
    // Taken where the pointer lies, so the figure doesn't jump under it
    held.current = { token, offset: { x: token.x - at.x, y: token.y - at.y }, at: { x: event.clientX, y: event.clientY }, moved: false };
    event.target.closest('[data-figure]')?.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    const drag = held.current;
    if (!drag || (!drag.moved && Math.hypot(event.clientX - drag.at.x, event.clientY - drag.at.y) < CLICK_PX)) return;
    drag.moved = true;
    // Also beside the map, where a figure at the edge reaches; `lands` keeps it inside
    const at = controls.pointAt(event, true);
    if (!at) return;
    const to = lands(drag.token, { x: at.x + drag.offset.x, y: at.y + drag.offset.y });
    if (going?.by === 'pointer' && going.to.x === to.x && going.to.y === to.y) return;
    setGoing({ lead: drag.token.key, to, keys: along(drag.token), by: 'pointer' });
  };
  const up = () => {
    if (held.current?.moved) {
      dragged.current = true;
      putDown();
    }
    held.current = null;
  };
  const cancel = () => {
    held.current = null;
    setGoing(null);
  };
  const click = (event: { target: EventTarget; shiftKey: boolean; detail: number }) => {
    const token = tokenOf(event.target);
    if (!token || (dragged.current && event.detail > 0)) return;
    if (onChoose && (choosing || event.shiftKey)) onChoose(token.key);
    else onOpen?.(token.key);
  };
  const press = (event: KeyboardEvent) => {
    const token = tokenOf(event.target);
    if (!token) return;
    const step = KEYS[event.key];
    if (step && token.movable && onMove) {
      event.preventDefault();
      const from = going?.lead === token.key ? going.to : token;
      const far = grid ? { x: grid.size, y: cellHeight(grid) } : { x: bare / 2, y: bare / 2 };
      // Between the rows of hexagons one step may still lie in the same cell
      const to = [1, 1.5].map((times) => lands(token, { x: from.x + step.x * far.x * times, y: from.y + step.y * far.y * times })).find(({ x, y }) => x !== from.x || y !== from.y);
      if (to) setGoing({ lead: token.key, to, keys: along(token), by: 'keyboard' });
      return;
    }
    if (going?.by !== 'keyboard') return;
    if (event.key === 'Enter') {
      event.preventDefault();
      putDown();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setGoing(null);
    }
  };

  const short = useMemo(() => shortNames(tokens), [tokens]);
  // A player with one character reads it as their own
  const alone = onOpen && !onChoose && tokens.filter(({ own }) => own).length === 1;

  const layer = useRef<HTMLDivElement>(null);
  const names = useRef(new Map<string, MapSize>());
  const spots = useRef(new Map<HTMLElement, NameSpot>());
  /** Written past React, which renders nothing while the map moves */
  const settle = useRef<(view: MapView) => void>(() => {});
  useLayoutEffect(() => {
    const buttons = new Map([...(layer.current?.querySelectorAll<HTMLElement>('[data-figure]') ?? [])].map((button) => [button.dataset.figure, button]));
    const figures = ordered.flatMap((token) => {
      const button = buttons.get(token.key);
      const label = button?.querySelector<HTMLElement>('.realm-figure__name');
      if (!button || !label) return [];
      const text = label.textContent ?? '';
      const name = names.current.get(text) ?? { width: label.offsetWidth, height: label.offsetHeight };
      if (name.width > 0) names.current.set(text, name);
      const { x, y, width } = shownAt(token);
      return [{ button, key: token.key, x, y, width, name, asked: token.key === open || chosen.has(token.key) }];
    });
    settle.current = ({ x, y, scale, width, height }) => {
      const found = nameSpots(figures.map((figure) => ({ ...figure, x: (figure.x - x) * scale, y: (figure.y - y) * scale, width: figure.width * scale })), { width, height });
      for (const { key, button } of figures) {
        const [spot, before] = [found.get(key), spots.current.get(button)];
        if (!spot || (before?.shown === spot.shown && before.above === spot.above && before.shift === spot.shift)) continue;
        spots.current.set(button, spot);
        button.toggleAttribute('data-crowded', !spot.shown);
        button.toggleAttribute('data-name-above', spot.above);
        button.style.setProperty('--shift', `${spot.shift}px`);
      }
    };
  });
  const arrived = useRef(false);
  const own = fighting && !onChoose ? tokens.find((token) => token.own) : undefined;
  useEffect(() => {
    if (!own || arrived.current) return;
    arrived.current = true;
    controls.arrive(own, FIGHT_ROOM);
  }, [own, controls]);
  // After every render, too: figures may have moved
  useEffect(() => controls.watch((view) => settle.current(view)));

  const [dx, dy] = going && lead ? [going.to.x - lead.x, going.to.y - lead.y] : [0, 0];
  return (
    // eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- one listener for all figures, which are buttons
    <div ref={layer} className="realm-figures" data-still={onOpen ? undefined : ''} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onClick={click} onKeyDown={press} onBlur={() => going?.by === 'keyboard' && putDown()}>
      {going && lead && (dx !== 0 || dy !== 0) && (
        <>
          <span className="realm-figure-from" style={place(lead, widthOf(lead))} />
          <span className="realm-figure-way" style={{ ...place(lead, Math.hypot(dx, dy)), '--turn': `${Math.atan2(dy, dx)}rad` } as CSSProperties} />
        </>
      )}
      {ordered.map((token) => {
        const at = shownAt(token);
        return <FigureButton key={token.key} lang={lang} token={token} x={at.x} y={at.y} width={at.width} going={under.has(token.key)} open={open === token.key} chosen={chosen.has(token.key)} choosing={choosing} still={!onOpen} name={calledIn(t, token)} short={token.own && alone ? t.you : short.get(token.key)} note={token.kept ? t.kept : token.unseen ? t.inFog : ''} />;
      })}
      {going && lead && length && (
        <span className="realm-figure-length" style={place(going.to, widthOf(lead))}>
          <span aria-hidden="true">{length}</span>
        </span>
      )}
      <p id="realm-figure-keys" className="sr-only">
        {t.keys}
      </p>
      <p className="sr-only" role="status">
        {going?.by === 'keyboard' && lead && length ? formatMessage(t.way, { name: calledIn(t, lead), length }) : ''}
      </p>
    </div>
  );
});

interface FigureButtonProps {
  lang: Locale;
  token: FigureToken;
  x: number;
  y: number;
  width: number;
  going: boolean;
  open: boolean;
  chosen: boolean;
  choosing: boolean;
  still: boolean;
  name: string;
  /** Stands on the map instead of the whole name */
  short?: string;
  /** Why players don't see it */
  note: string;
}

/** Length of the ring in its own units; four parts leave gaps between them */
const ROUND = 100;
const GAP = 3;

/** Hit points around the picture: what is left, from the top to the right */
/** The line around a figure from the top on, in the shape of its camp (`--shape` in maps.late.css) */
const RING_WAY: Record<Fighter['camp'], string> = {
  friend: 'M50 3A47 47 0 0 1 50 97A47 47 0 0 1 50 3',
  foe: 'M50 3H83Q97 3 97 17V83Q97 97 83 97H17Q3 97 3 83V17Q3 3 17 3H50',
  neutral: 'M50 3A47 47 0 0 1 97 50V83Q97 97 83 97H17Q3 97 3 83V50A47 47 0 0 1 50 3',
};

function Ring({ ring, camp }: { ring: FighterRing; camp: Fighter['camp'] }) {
  const left = 'parts' in ring ? 0 : (Math.max(0, Math.min(ring.hp, ring.hpMax)) / Math.max(1, ring.hpMax)) * ROUND;
  const way = { d: RING_WAY[camp], pathLength: ROUND };
  return (
    <svg className="realm-figure-ring" viewBox="0 0 100 100" aria-hidden="true">
      <path {...way} className="realm-figure-ring__lost" />
      {'parts' in ring
        ? Array.from({ length: ring.parts }, (_, part) => <path key={part} {...way} strokeDasharray={`${ROUND / 4 - GAP} ${ROUND}`} strokeDashoffset={-(part * ROUND) / 4 - GAP / 2} />)
        : left > 0 && <path {...way} strokeDasharray={`${left} ${ROUND}`} />}
    </svg>
  );
}

const FigureButton = memo(function FigureButton({ lang, token, x, y, width, going, open, chosen, choosing, still, name, short, note }: FigureButtonProps) {
  const { fighter } = token;
  const unveiling = useUnveiling(fighter?.hidden === true);
  const masked = getTranslations(lang).mapFigures.fight.hidden;
  const says = [note, ...(fighter ? [fighter.masked ? masked : null, turnText(lang, fighter), healthText(lang, fighter), ...stateTexts(lang, fighter)] : [])].filter(Boolean);
  return (
    <button
      type="button"
      className="realm-figure"
      style={place({ x, y }, width)}
      data-figure={token.key}
      data-kind={token.kind}
      data-nameless={(token.name === '' && token.kind !== 'unknown') || undefined}
      data-own={token.own || undefined}
      data-pale={note !== '' || undefined}
      data-camp={fighter?.camp}
      data-turn={fighter?.turn === 'now' || undefined}
      data-unveiling={unveiling || undefined}
      data-down={fighter?.down || undefined}
      data-going={going || undefined}
      data-chosen={chosen || undefined}
      // Where a drag belongs to the figure and not to the map: always with the mouse, with a finger after a tap
      data-map-hold={still || !token.movable ? undefined : open || chosen ? 'all' : 'mouse'}
      tabIndex={still ? -1 : undefined}
      aria-expanded={choosing ? undefined : open}
      aria-pressed={choosing ? chosen : undefined}
      aria-describedby={token.movable ? 'realm-figure-keys' : undefined}
    >
      <FigureFace kind={token.kind} face={token.card} fighter={fighter} />
      {fighter?.ring && <Ring ring={fighter.ring} camp={fighter.camp} />}
      <span className="realm-figure__name">
        {short === undefined || short === name ? (
          name
        ) : (
          <>
            <span aria-hidden="true">{short}</span>
            <span className="sr-only">{name}</span>
          </>
        )}
        {says.length > 0 && <span className="sr-only">. {says.join('. ')}</span>}
      </span>
      {token.kept ? <Icon name="eye-off" className="realm-figure__kept" /> : fighter?.masked && <Icon name={mapIcon('mask')} className="realm-figure__kept" />}
      {!chosen && fighter && !fighter.down && fighter.conditions.length > 0 && <Icon name={fighter.conditions.includes('prone') ? mapIcon('prone') : 'shield-alert'} className="realm-figure__state" />}
      {chosen && <Icon name="check" className="realm-figure__chosen" />}
    </button>
  );
});
