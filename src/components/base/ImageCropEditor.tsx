/**
 * ImageCropEditor: chooses the visible part of an image per use (phase F8)
 * without changing the file. The frame keeps the use's aspect ratio; drag
 * to move, drag a corner to resize, buttons or the mouse wheel to zoom,
 * arrow keys and +/- on the focused frame. Always shown through `later`, which brings its styles. Crops are fractions of the original (src/lib/images/crop.ts).
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import Button from './Button';
import SegmentedControl from './SegmentedControl';
import {
  clampCrop,
  cropFrameStyle,
  cropZoom,
  defaultCrop,
  IMAGE_USE_ASPECTS,
  moveCrop,
  resizeCrop,
  zoomCrop,
  type CropCorner,
  type ImageCrop,
  type ImageCrops,
  type ImageUse,
} from '../../lib/images/crop';
import type { TranslationDictionary } from '../../i18n/en';
import styles from '../../styles/crop.late.css?url';

export { styles };

interface ImageCropEditorProps<U extends ImageUse> {
  src: string;
  alt: string;
  uses: readonly U[];
  value: ImageCrops<U>;
  onChange: (value: ImageCrops<U>) => void;
  labels: TranslationDictionary['imageUpload'];
  /** Without the small preview, when the view shows the result itself; `hint` then says what happens with the crop */
  bare?: boolean;
  hint?: string | ((use: U) => string);
  /** Formats that follow the window; the others are fixed (IMAGE_USE_ASPECTS) */
  aspects?: Partial<Record<U, number>>;
  /** The frame of a use whose stored part fits another format or was not chosen yet; null: as stored */
  frame?: (use: U, imageAspect: number) => ImageCrop | null;
  /** The picture has loaded: its format and its width in pixels */
  onImage?: (image: { aspect: number; width: number }) => void;
  /** A larger preview of a use in place of the small one, below the picture */
  sample?: (use: U, crop: ImageCrop) => ReactNode;
}

const ZOOM_STEP = 1.15;
const MOVE_STEP = 0.01;
const CORNERS: CropCorner[] = ['nw', 'ne', 'sw', 'se'];

export default function ImageCropEditor<U extends ImageUse>({ src, alt, uses, value, onChange, labels, bare = false, hint = labels.cropHint, aspects, frame, onImage, sample }: ImageCropEditorProps<U>) {
  const [use, setUse] = useState<U>(uses[0]);
  const [imageAspect, setImageAspect] = useState<number | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; crop: ImageCrop } | null>(null);
  const resize = useRef<CropCorner | null>(null);

  const aspect = aspects?.[use] ?? IMAGE_USE_ASPECTS[use];
  const crop = imageAspect ? (frame?.(use, imageAspect) ?? value[use] ?? defaultCrop(imageAspect, aspect)) : null;
  const set = (next: ImageCrop) => onChange({ ...value, [use]: clampCrop(next) });
  const zoom = (factor: number) => crop && imageAspect && set(zoomCrop(crop, factor, imageAspect, aspect));

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!crop) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, crop };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    const box = stage.current?.getBoundingClientRect();
    if (!start || !box) return;
    set(moveCrop(start.crop, (event.clientX - start.x) / box.width, (event.clientY - start.y) / box.height));
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  // Corner handles: the opposite corner stays, the aspect is kept
  const onCornerDown = (corner: CropCorner) => (event: ReactPointerEvent<HTMLSpanElement>) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    resize.current = corner;
  };
  const onCornerMove = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const corner = resize.current;
    const box = stage.current?.getBoundingClientRect();
    if (!corner || !box || !crop || !imageAspect) return;
    const point = { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
    set(resizeCrop(crop, corner, point, imageAspect, aspect));
  };
  const onCornerUp = () => {
    resize.current = null;
  };

  const zoomed = crop && imageAspect ? cropZoom(crop, imageAspect, aspect) : 1;
  const canZoomIn = Boolean(crop && imageAspect && zoomCrop(crop, ZOOM_STEP, imageAspect, aspect).width < crop.width - 1e-6);

  // React wheel listeners are passive; zooming must keep the page from scrolling
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomRef.current(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);
  const large = crop && sample?.(use, crop);
  const percent = (fraction: number) => `${fraction * 100}%`;

  return (
    // Only the parts: what else stands in the value changes nothing by itself
    <div className="space-y-3" data-choice={JSON.stringify(uses.map((entry) => value[entry] ?? null))}>
      {uses.length > 1 && (
        <div data-switches-view>
          <SegmentedControl<U> label={labels.cropUse} options={uses.map((entry) => ({ value: entry, label: labels.uses[entry] }))} value={use} onChange={setUse} />
        </div>
      )}
      <p className="text-2xs text-fg-muted">{typeof hint === 'function' ? hint(use) : hint}</p>
      <div className="flex flex-wrap items-start gap-4">
        <div
          ref={stage}
          className={`realm-crop-stage bg-surface-sunken ${large ? 'realm-crop-stage--sampled' : ''}`}
        >
          <img
            src={src}
            alt={alt}
            draggable={false}
            onLoad={(event) => {
              const image = event.currentTarget;
              if (image.naturalWidth === 0 || image.naturalHeight === 0) return;
              setImageAspect(image.naturalWidth / image.naturalHeight);
              onImage?.({ aspect: image.naturalWidth / image.naturalHeight, width: image.naturalWidth });
            }}
          />
          {crop && (
            // eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- the crop frame moves with the arrow keys and the pointer
            <div
              role="group"
              // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- the crop frame takes focus so the arrow keys move it
              tabIndex={0}
              aria-label={labels.cropFrame}
              className={`realm-crop-frame ${use === 'avatar' ? 'realm-crop-frame--round' : ''}`}
              style={{ left: percent(crop.x), top: percent(crop.y), width: percent(crop.width), height: percent(crop.height) }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onKeyDown={(event) => {
                const moves: Record<string, [number, number]> = { ArrowLeft: [-MOVE_STEP, 0], ArrowRight: [MOVE_STEP, 0], ArrowUp: [0, -MOVE_STEP], ArrowDown: [0, MOVE_STEP] };
                if (moves[event.key]) {
                  event.preventDefault();
                  set(moveCrop(crop, ...moves[event.key]));
                } else if (event.key === '+' || event.key === '=') {
                  event.preventDefault();
                  zoom(ZOOM_STEP);
                } else if (event.key === '-') {
                  event.preventDefault();
                  zoom(1 / ZOOM_STEP);
                }
              }}
            >
              {CORNERS.map((corner) => (
                <span
                  key={corner}
                  className={`realm-crop-handle realm-crop-handle--${corner}`}
                  aria-hidden="true"
                  onPointerDown={onCornerDown(corner)}
                  onPointerMove={onCornerMove}
                  onPointerUp={onCornerUp}
                  onPointerCancel={onCornerUp}
                />
              ))}
            </div>
          )}
        </div>
        {!bare && !large && <div className="space-y-2">
          <span className="block text-2xs font-semibold text-fg-secondary">{labels.cropPreview}</span>
          <div
            className={`relative overflow-hidden border border-line-subtle bg-surface-sunken ${use === 'avatar' ? 'h-24 w-24 rounded-xl' : 'w-48 rounded-lg'}`}
            style={{ aspectRatio: String(aspect) }}
          >
            <img src={src} alt="" style={cropFrameStyle(crop)} />
          </div>
        </div>}
        {large && <div className="realm-crop-beside">{large}</div>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" icon="minus" disabled={!crop || zoomed <= 1.001} onClick={() => zoom(1 / ZOOM_STEP)}>
          {labels.zoomOut}
        </Button>
        <Button type="button" size="sm" variant="secondary" icon="plus" disabled={!canZoomIn} onClick={() => zoom(ZOOM_STEP)}>
          {labels.zoomIn}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          icon="rotate-ccw"
          disabled={!value[use]}
          onClick={() => {
            const next = { ...value };
            delete next[use];
            onChange(next);
          }}
        >
          {labels.resetCrop}
        </Button>
      </div>
    </div>
  );
}
