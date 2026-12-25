/**
 * The editor of drawn maps over the whole page (plan
 * 20261224_plan_map_drawing.md, step 6): tools at the left, what they can be
 * set to at the right. Loaded only when someone opens it. Phones show the
 * drawing only.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Button from '../../base/Button';
import Icon, { type IconName } from '../../base/Icon';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapDrawing';
import { FIRST_OPTIONS, TOOLS, type Hand, type ToolName } from '../../../lib/maps/drawing/hand';
import type { DrawingPart } from '../../../lib/maps/drawing/parts';
import type { Picked } from '../../../lib/maps/drawing/shapes';
import { showToast } from '../../../lib/ui/toast';
import styles from '../../../styles/map-drawing.late.css?url';
import { useWide } from '../useWide';
import DrawCanvas, { CELL } from './DrawCanvas';
import DrawPanel from './DrawPanel';
import { useDrawing } from './useDrawing';

/** By address, so that the overview starts without them (src/lib/ui/lateStyles.ts) */
export { styles };

const ICONS: Record<ToolName, IconName> = { select: 'pointer', ground: 'brush', path: 'route', room: 'room', wall: 'wall', door: 'door', erase: 'eraser' };
/** As in map-drawing.late.css */
const TABLET = '(max-width: 80rem)';
/** Cells of a new map */
const NEW = { width: 40, height: 30, ground: 'meadow@1' } as const;

export default function DrawPage({ lang, onClose }: { lang: Locale; onClose: () => void }) {
  const t = getTranslations(lang).mapDrawing;
  const wide = useWide();
  const root = useRef<HTMLDivElement>(null);
  const hand = useRef<Hand | null>(null);
  const drawing = useDrawing();
  const [tool, setTool] = useState<ToolName>('room');
  const [options, setOptions] = useState(FIRST_OPTIONS);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [open, setOpen] = useState(true);
  const size = useMemo(() => ({ width: NEW.width * CELL, height: NEW.height * CELL }), []);
  // On a tablet the names of the areas would take half of the map
  useEffect(() => {
    if (!window.matchMedia(TABLET).matches) return;
    const ribbon = (small: boolean) => window.dispatchEvent(new CustomEvent('realm:ribbon-small', { detail: { small } }));
    ribbon(true);
    return () => void ribbon(false);
  }, []);
  useEffect(() => root.current?.querySelector<HTMLElement>('[data-draw-back]')?.focus({ preventScroll: true }), []);

  const change = (changed: readonly DrawingPart[], removed: readonly string[] = []) => {
    if (!drawing.change(changed, removed)) showToast(t.page.full, 'danger');
  };
  const remove = () => {
    const part = picked && drawing.current().find(({ id }) => id === picked.id);
    if (!part) return;
    if (picked.opening && part.kind === 'room') change([{ ...part, openings: part.openings.filter(({ id }) => id !== picked.opening) }]);
    else change([], [part.id]);
    setPicked(null);
  };
  const choose = (next: ToolName) => {
    setTool(next);
    setPicked(null);
    setOpen(true);
  };

  const onKey = useRef((_event: KeyboardEvent) => {});
  onKey.current = (event) => {
    // The page has the focus once a button that held it is disabled, as "Redo" after the last step
    const here = event.target === document.body || (event.target instanceof Node && root.current?.contains(event.target));
    if (event.defaultPrevented || !here) return;
    const typing = event.target instanceof HTMLInputElement;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !typing && (key === 'z' || key === 'y')) {
      event.preventDefault();
      hand.current?.cancel();
      if (key === 'y' || event.shiftKey) drawing.redo?.();
      else drawing.undo?.();
    } else if (event.key === 'Escape') {
      if (!hand.current?.cancel()) setPicked(null);
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && !typing && picked) {
      event.preventDefault();
      remove();
    }
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey.current(event);
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, []);

  return (
    <div ref={root} className="realm-map-page">
      <div className="realm-map realm-draw">
        <div className="realm-map__head realm-map-panel">
          <Button variant="ghost" size="sm" data-draw-back="" aria-label={t.page.back} title={t.page.back} onClick={onClose}>
            <Icon name="arrow-left" />
          </Button>
          <h2 className="truncate px-1.5 font-serif text-base font-bold text-heading">{t.page.untitled}</h2>
          <p className="hidden truncate pr-1.5 text-sm text-fg-muted md:block">{t.page.onlyHere}</p>
          {wide && (
            <>
              <Button variant="ghost" size="sm" aria-label={t.page.undo} title={t.page.undo} disabled={!drawing.undo} onClick={() => drawing.undo?.()}>
                <Icon name="undo" />
              </Button>
              <Button variant="ghost" size="sm" aria-label={t.page.redo} title={t.page.redo} disabled={!drawing.redo} onClick={() => drawing.redo?.()}>
                <Icon name="redo" />
              </Button>
            </>
          )}
        </div>
        {wide ? (
          <div className="realm-draw__tools realm-map-panel" role="toolbar" aria-label={t.page.tools} aria-orientation="vertical">
            {TOOLS.map((name) => (
              <button key={name} type="button" className="realm-draw-tool" aria-pressed={tool === name} onClick={() => choose(name)}>
                <Icon name={ICONS[name]} />
                {t.tools[name]}
              </button>
            ))}
          </div>
        ) : (
          <p className="realm-draw__small realm-map-panel">{t.page.small}</p>
        )}
        <DrawCanvas
          lang={lang}
          title={t.page.untitled}
          size={size}
          ground={NEW.ground}
          parts={drawing.parts}
          current={drawing.current}
          tool={wide ? tool : null}
          options={options}
          picked={picked}
          onPicked={setPicked}
          onDone={change}
          onFull={() => showToast(t.page.rubbedFull, 'info')}
          hand={hand}
        />
        {wide && (
          <section className="realm-draw__panel realm-map-panel" aria-label={t.titles[tool]}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif text-base font-bold text-heading">{t.titles[tool]}</h3>
              <Button variant="ghost" size="sm" aria-expanded={open} aria-label={open ? t.page.closePanel : t.page.openPanel} title={open ? t.page.closePanel : t.page.openPanel} onClick={() => setOpen(!open)}>
                <Icon name={open ? 'chevron-up' : 'chevron-down'} />
              </Button>
            </div>
            {open && (
              <div className="realm-draw__fields">
                <DrawPanel lang={lang} tool={tool} options={options} onOptions={setOptions} drawing={drawing} picked={picked} onRemove={remove} onChange={(part) => change([part])} onHide={(of, on) => picked && !drawing.hide(picked.id, of, on) && showToast(t.page.full, 'danger')} />
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
