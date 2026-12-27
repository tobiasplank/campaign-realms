/**
 * An encrypted picture on a sheet of parchment, as maps lie on theirs
 * (`drawSheet`, plan 07b): `whole` shows all of it as large as its place
 * allows (width of the parent, `max-height` of the style), `fill` fills a box
 * of fixed size for lists. The place has its size before the picture is there.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { drawSheet, filledBy, SHEET_RIM, type SheetPictures } from '../../lib/maps/view/draw';
import { sheetPictures } from '../../lib/maps/view/sheet';
import type { SceneImage } from '../../lib/presentation/piece';
import { useWikiImage } from '../codex/useWikiImage';

interface Props {
  image: SceneImage;
  /** What the picture is; without it, it is decoration beside its words */
  label?: string;
  fit?: 'whole' | 'fill';
  /** Parchment around it, in CSS pixels */
  rim?: number;
  /** Shown in its place when it can't be opened */
  gone?: string;
}

interface Box {
  width: number;
  height: number;
}

/** Small rims are drawn from a finer sheet, otherwise grain and worn edge look coarse */
const FINE_RIM = 9;

function draw(canvas: HTMLCanvasElement, picture: HTMLImageElement, box: Box, rim: number, sheet: SheetPictures | null): void {
  const finer = rim < FINE_RIM ? 2 : 1;
  const pixels = Math.min(2, window.devicePixelRatio || 1);
  const ratio = pixels / finer;
  canvas.width = Math.round(box.width * pixels);
  canvas.height = Math.round(box.height * pixels);
  const context = canvas.getContext('2d');
  if (!context) return;
  const inner = { width: box.width - 2 * rim, height: box.height - 2 * rim };
  const part = filledBy({ width: picture.naturalWidth, height: picture.naturalHeight }, inner);
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, part.x, part.y, part.width, part.height, rim * pixels, rim * pixels, inner.width * pixels, inner.height * pixels);
  const scale = part.scale * finer;
  const at = (-rim * finer) / scale;
  if (sheet) drawSheet(context, sheet, part, { x: at, y: at, scale, width: box.width * finer, height: box.height * finer, rim: (rim * finer) / SHEET_RIM }, ratio);
}

/** The largest box of the picture's shape inside the place */
export function wholeBox(image: Box, place: Box, rim: number): Box {
  const scale = Math.min((place.width - 2 * rim) / image.width, (place.height - 2 * rim) / image.height);
  return { width: Math.round(image.width * scale) + 2 * rim, height: Math.round(image.height * scale) + 2 * rim };
}

export default function ParchmentPicture({ image, label, fit = 'whole', rim = 14, gone }: Props) {
  const place = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const url = useWikiImage(image);
  const { width, height } = image;

  useLayoutEffect(() => {
    const element = place.current;
    if (!element) return;
    const measure = () => {
      const { clientWidth, clientHeight } = element;
      if (clientWidth < 1) return;
      const most = Number.parseFloat(getComputedStyle(element).maxHeight);
      const next = fit === 'fill' ? { width: clientWidth, height: clientHeight } : wholeBox({ width, height }, { width: clientWidth, height: Number.isFinite(most) ? most : window.innerHeight }, rim);
      setBox((before) => (before?.width === next.width && before.height === next.height ? before : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // Its largest height follows the window
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [fit, width, height, rim]);

  useEffect(() => {
    if (!url || !box) return;
    let active = true;
    const picture = new Image();
    picture.src = url;
    Promise.all([picture.decode(), sheetPictures().catch(() => null)]).then(
      ([, sheet]) => {
        if (active && canvas.current) draw(canvas.current, picture, box, rim, sheet);
      },
      () => console.error('[presentation] Drawing a picture failed'),
    );
    return () => {
      active = false;
    };
  }, [url, box, rim]);

  return (
    <div ref={place} className="realm-parchment-picture" data-fit={fit}>
      {url === null && gone ? (
        <p className="p-6 text-sm text-fg-muted">{gone}</p>
      ) : (
        <canvas ref={canvas} className="mx-auto" style={box ? { width: box.width, height: box.height } : undefined} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} />
      )}
    </div>
  );
}
