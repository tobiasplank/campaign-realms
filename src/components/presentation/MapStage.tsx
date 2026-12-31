/**
 * A map on the table (plan 07b): the picture drawn for it on its sheet of
 * parchment, with the names as ink over it. Everyone looks at the part the DM
 * chose; the DM chooses it by moving the map here, players move it for
 * themselves and come back with one button. On the second screen nobody
 * touches it. Loaded late with the styles of open maps.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Button from '../base/Button';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import '../../i18n/parts/presentation';
import type { MapSize } from '../../lib/maps/tiles';
import { drawSheet, type SheetPictures } from '../../lib/maps/view/draw';
import { sheetPictures } from '../../lib/maps/view/sheet';
import { samePart, type MapPart, type MapPiece } from '../../lib/presentation/mapPiece';
import { partOf } from '../../lib/presentation/mapSheet';
import { formatMessage } from '../../lib/ui/format';
import { useWikiImage } from '../codex/useWikiImage';
import { useCamera, type MapControls } from '../maps/useCamera';
import MapNames from './MapNames';
import styles from '../../styles/maps.late.css?url';
import '../../styles/table.css';

export { styles };

/** After this long without another move the DM's part counts as chosen */
const SETTLED_MS = 600;
/** Starts whole, as a map in fog does */
const WHOLE = {};

const areaOf = ({ width, height }: MapSize, part: MapPart | undefined) => (part ? { x: part.x * width, y: part.y * height, width: part.width * width, height: part.height * height } : { x: 0, y: 0, width, height });

interface Props {
  piece: MapPiece;
  lang: Locale;
  /** All of the screen */
  full?: boolean;
  /** Nobody moves it (second screen) */
  still?: boolean;
  /** The DM chose another part for everyone; undefined for all of it */
  onAim?: (part: MapPart | undefined) => void;
}

export default function MapStage({ piece, lang, full = false, still = false, onAim }: Props) {
  const dictionary = getTranslations(lang);
  const t = dictionary.presentation;
  const place = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const names = useRef<HTMLUListElement>(null);
  const { image, part, title, places } = piece;
  const url = useWikiImage(image);
  const { width, height } = image;
  const size = useMemo(() => ({ width, height }), [width, height]);
  const named = useMemo(() => (places ?? []).map(({ x, y, name }) => ({ x: x * width, y: y * height, name })), [places, width, height]);
  /** Somebody moves the map for themselves */
  const [free, setFree] = useState(false);

  /** What is drawn; after `renewed` the old picture stays until the new one is there */
  const drawn = useRef<{ picture: HTMLImageElement; size: MapSize } | null>(null);
  const redraw = useRef<() => void>(() => undefined);
  const { controls } = useCamera({ id: piece.at, size, fog: WHOLE }, root, (request) => {
    const surface = canvas.current;
    const context = surface?.getContext('2d');
    if (!surface || !context) return null;
    redraw.current = request;
    let closed = false;
    let sheet: SheetPictures | null = null;
    sheetPictures().then(
      (pictures) => {
        if (closed) return;
        sheet = pictures;
        request();
      },
      () => console.error('[presentation] Loading the parchment failed'),
    );
    return {
      draw: ({ view, ratio }) => {
        const [across, down] = [Math.round(view.width * ratio), Math.round(view.height * ratio)];
        if (surface.width !== across || surface.height !== down) Object.assign(surface, { width: across, height: down });
        context.clearRect(0, 0, across, down);
        const layer = names.current?.style;
        if (layer) {
          layer.transform = `translate(${-view.x * view.scale}px, ${-view.y * view.scale}px)`;
          layer.setProperty('--scale', String(view.scale));
        }
        const { current } = drawn;
        if (!current) return;
        const scale = view.scale * ratio;
        context.imageSmoothingQuality = 'high';
        context.drawImage(current.picture, -view.x * scale, -view.y * scale, current.size.width * scale, current.size.height * scale);
        if (sheet) drawSheet(context, sheet, current.size, view, ratio);
      },
      close: () => {
        closed = true;
        redraw.current = () => undefined;
      },
    };
  });

  useEffect(() => {
    if (!url) return;
    let active = true;
    const picture = Object.assign(new Image(), { src: url });
    picture.decode().then(
      () => {
        if (!active) return;
        drawn.current = { picture, size };
        redraw.current();
      },
      () => console.error('[presentation] Drawing a map failed'),
    );
    return () => {
      active = false;
    };
  }, [url, size]);

  useChosenPart({ root: place, screen: root, controls, size, part, at: piece.at, free, setFree, still, onAim });

  // The wheel moves the page; with Ctrl, or on the whole screen, it zooms
  useEffect(() => {
    const box = place.current;
    if (!box || full) return;
    const wheel = (event: WheelEvent) => !event.ctrlKey && event.stopPropagation();
    box.addEventListener('wheel', wheel, { capture: true });
    return () => box.removeEventListener('wheel', wheel, { capture: true });
  }, [full]);

  const label = title ? formatMessage(t.map.named, { title }) : t.map.unnamed;
  if (url === null) return <p className="p-6 text-sm text-fg-muted">{t.pictureGone}</p>;
  return (
    <figure className="realm-table-map" data-full={full || undefined} data-aim={onAim && !full ? '' : undefined}>
      <div ref={place} className="realm-table-map__place" style={{ '--map-ratio': width / height } as CSSProperties}>
        <MapNames layer={names} screen={root} canvas={canvas} lang={lang} label={label} size={size} places={named} controls={still ? null : controls}>
          {free && !still && (
            <span className="realm-map-panel realm-table-map__back" data-map-panel="">
              <Button variant="ghost" size="sm" icon="eye" onClick={() => setFree(false)}>
                {t.map.back}
              </Button>
            </span>
          )}
        </MapNames>
      </div>
      {title && <figcaption>{title}</figcaption>}
      {onAim && !full && <p className="text-sm text-fg-secondary">{t.map.aimHint}</p>}
    </figure>
  );
}

interface Chosen {
  /** Around the map and its buttons */
  root: React.RefObject<HTMLDivElement | null>;
  /** What the camera fills */
  screen: React.RefObject<HTMLDivElement | null>;
  controls: MapControls;
  size: MapSize;
  part: MapPart | undefined;
  at: string;
  free: boolean;
  setFree: (free: boolean) => void;
  still: boolean;
  onAim?: (part: MapPart | undefined) => void;
}

/** Keeps the view on the part the DM chose, and tells what somebody chooses here once the map stands still */
function useChosenPart({ root, screen, controls, size, part, at, free, setFree, still, onAim }: Chosen): void {
  const now = useRef({ part, free, size, setFree, onAim });
  now.current = { part, free, size, setFree, onAim };
  /** What stands on this screen: a part the DM chose here comes back from the server and moves nothing */
  const stands = useRef<{ part: MapPart | undefined; at: string } | null>(null);

  useEffect(() => {
    if (free) return;
    const before = stands.current;
    if (before?.at === at && samePart(before.part, part)) return;
    stands.current = { part, at };
    controls.frame(areaOf(now.current.size, part), before !== null);
  }, [controls, part, at, free]);

  useEffect(() => {
    // Back to the part of the DM, wherever somebody looked before
    if (free) stands.current = { part: { x: 0, y: 0, width: 0, height: 0 }, at };
  }, [free, at]);

  useEffect(() => {
    const [box, view] = [root.current, screen.current];
    if (!box || !view) return;
    // Another size of the window shows the same part; the camera's own observer runs before this one
    const watch = new ResizeObserver(() => {
      if (!now.current.free) controls.frame(areaOf(now.current.size, now.current.part), false);
    });
    watch.observe(view);
    if (still) return () => watch.disconnect();
    let timer = 0;
    let own = false;
    let shown: ReturnType<typeof partOf> | null = null;
    const held = new Set<number>();
    const settle = () => {
      if (held.size > 0) return wait();
      own = false;
      if (shown === null) return;
      const { part: chosen, onAim: aim, setFree: release } = now.current;
      if (samePart(shown, chosen)) return;
      if (!aim) return release(true);
      stands.current = { part: shown, at };
      aim(shown);
    };
    const wait = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(settle, SETTLED_MS);
    };
    const begin = () => {
      if (!own) shown = null;
      own = true;
      wait();
    };
    const stop = controls.watch((camera) => {
      if (!own) return;
      shown = partOf(now.current.size, camera);
      wait();
    });
    const down = (event: PointerEvent) => {
      held.add(event.pointerId);
      begin();
    };
    const up = (event: PointerEvent) => held.delete(event.pointerId);
    const listening = new AbortController();
    const { signal } = listening;
    box.addEventListener('pointerdown', down, { signal });
    window.addEventListener('pointerup', up, { signal });
    window.addEventListener('pointercancel', up, { signal });
    for (const kind of ['wheel', 'keydown', 'click'] as const) box.addEventListener(kind, begin, { signal, passive: true });
    return () => {
      watch.disconnect();
      listening.abort();
      window.clearTimeout(timer);
      stop();
    };
  }, [root, screen, controls, still, at]);
}
