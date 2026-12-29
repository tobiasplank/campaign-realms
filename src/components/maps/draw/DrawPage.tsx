/**
 * The editor of drawn maps over the whole page (plan
 * 20261224_plan_map_drawing.md, step 6): tools at the left, what they can be
 * set to at the right. Loaded only when someone opens it. Phones show the
 * drawing only.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import CollabAvatars from '../../base/CollabAvatars';
import Dialog from '../../base/Dialog';
import Icon, { type IconName } from '../../base/Icon';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapDrawing';
import { mapIcon } from '../../../lib/icons/maps';
import { FIRST_OPTIONS, TOOLS, type Hand, type ToolName, type ToolOptions } from '../../../lib/maps/drawing/hand';
import type { OpenableDrawing } from '../../../lib/maps/drawing/drawings';
import type { CellPoint } from '../../../lib/maps/drawing/outline';
import { DRAWING_LIMITS, type DrawingPart } from '../../../lib/maps/drawing/parts';
import { followMap, seenAfter } from '../../../lib/maps/drawing/places';
import { boundsOf, fullTurn, isThing, moved, type Picked } from '../../../lib/maps/drawing/shapes';
import { saveMark, type SaveState } from '../../../lib/maps/drawing/saving';
import type { LiveEditor } from '../../../lib/realtime/live';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import type { WorldGraph } from '../../../lib/world';
import styles from '../../../styles/map-drawing.late.css?url';
import { later } from '../../base/Later';
import type { MapAccess } from '../OpenMapPage';
import type { MapItem } from '../MapsApp';
import { useWide } from '../useWide';
import DrawCanvas, { CELL, endTyping } from './DrawCanvas';
import DrawPanel from './DrawPanel';
import { useDrawing, useSaver } from './useDrawing';

/** By address, so that the overview starts without them (src/lib/ui/lateStyles.ts) */
export { styles };

const ICONS: Record<ToolName, IconName> = { select: mapIcon('pointer'), ground: mapIcon('brush'), water: mapIcon('waves'), path: mapIcon('route'), room: mapIcon('room'), wall: mapIcon('wall'), door: mapIcon('door'), object: 'armchair', label: 'type', place: 'map-pin', erase: mapIcon('eraser') };
/** As in map-drawing.late.css */
const TABLET = '(max-width: 80rem)';
const FinishDialog = later(() => import('./FinishDialog'));
const DrawingDialog = later(() => import('./DrawingDialog'));

interface DrawPageProps {
  lang: Locale;
  access: MapAccess;
  drawing: OpenableDrawing;
  /** The DM roles, for their pictures */
  editors: readonly LiveEditor[];
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  /** Set while something is not stored: asks before leaving, for the browser's way back */
  guard: RefObject<(() => void) | null>;
  /** The finished map it made */
  map: MapItem | null;
  onClose: () => void;
  onFinished: (mapId: string) => Promise<void>;
}

export default function DrawPage(props: DrawPageProps) {
  const { lang, access, drawing, onClose } = props;
  const t = getTranslations(lang).mapDrawing.page;
  const open = useSaver(access.campaignId, drawing);
  const waiting = useDelayedFlag(open === null);
  if (open !== null && open !== 'failed') return <Editor {...props} open={open} />;
  return (
    <div className="realm-map-page">
      <div className="realm-map realm-draw">
        <div className="realm-map__head realm-map-panel">
          <Button variant="ghost" size="sm" aria-label={t.back} title={t.back} onClick={onClose}>
            <Icon name="arrow-left" />
          </Button>
          {waiting && (
            <p className="flex items-center gap-2 px-1.5 text-sm text-fg-secondary" role="status">
              <Icon name="loader" className="animate-spin text-accent" />
              {t.loading}
            </p>
          )}
        </div>
        {open === 'failed' && (
          <div className="realm-map__notes">
            <Alert tone="danger">{t.loadFailed}</Alert>
          </div>
        )}
      </div>
    </div>
  );
}

/** How long the others are out of sight before it says so */
const APART_AFTER_MS = 5000;
/** Cells between a thing and its copy */
const COPY_BESIDE = 0.5;
/** Degrees the key R turns by */
const KEY_TURN = 45;

/** From here on a cell is larger than a room, so the ground comes first */
const ROOMS_UP_TO_FEET = 10;

/** Whether all is stored, in one word; a problem has its own note */
function SavedMark({ lang, saved, begun }: { lang: Locale; saved: SaveState; begun: boolean }) {
  const t = getTranslations(lang).mapDrawing.page;
  const saving = useDelayedFlag(saved.saving);
  const mark = saving ? 'saving' : saveMark(saved, begun);
  return (
    <p className="hidden items-center gap-1.5 truncate px-1.5 text-sm text-fg-muted md:flex">
      {mark === 'saved' && <Icon name="check" />}
      {t[mark]}
    </p>
  );
}

/** After a change in the panel, so that a slider being pulled isn't taken away between two steps */
const SETTING_MS = 1000;
/** After a key in a name or text. Whoever leaves it half typed doesn't keep others out for long; what is typed is stored when somebody takes the part. */
const TYPING_MS = 20_000;

/** The part that is being changed right now in the panel; `workOn` says so for a while */
function useWorking(): [string | null, (id: string | null, ms: number) => void] {
  const [id, setId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const workOn = useCallback((next: string | null, ms: number) => {
    setId(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setId(null), ms);
  }, []);
  return [id, workOn];
}

function Editor({ lang, access, drawing: source, editors, map, onFinished, graph, reloadGraph, guard, onClose, open: opened }: DrawPageProps & { open: Parameters<typeof useDrawing>[2] }) {
  const t = getTranslations(lang).mapDrawing;
  const wide = useWide();
  const root = useRef<HTMLDivElement>(null);
  const hand = useRef<Hand | null>(null);
  const look = useRef<((point: CellPoint) => void) | null>(null);
  const nameOf = (userId: string) => editors.find(({ id }) => id === userId)?.name || t.together.someone;
  const [picked, setPicked] = useState<Picked | null>(null);
  const [typing, setTyping] = useState(false);
  const drawing = useDrawing(access, source.id, opened, {
    onLost: (id, userId) => {
      // What was typed counts, what was being pulled jumps back; nothing to talk about when it only was picked
      if (typing || hand.current?.begun()) showToast(formatMessage(t.together.lost, { name: nameOf(userId) }), 'info');
      endTyping();
      hand.current?.cancel();
      setPicked((before) => (before?.id === id ? null : before));
    },
    onBusy: (userId) => showToast(formatMessage(t.together.notBack, { name: nameOf(userId) }), 'info'),
  });
  const { saved, settings } = drawing;
  const title = map?.title ?? settings.title;
  const [tool, setTool] = useState<ToolName>(() => (settings.cell && (settings.cell.unit === 'mi' || settings.cell.value > ROOMS_UP_TO_FEET) ? 'ground' : 'room'));
  const [dialog, setDialog] = useState<'settings' | 'finish' | 'leave' | null>(null);
  const [chosen, setOptions] = useState(FIRST_OPTIONS);
  const [open, setOpen] = useState(true);
  const [halfDrawn, setHalfDrawn] = useState(false);
  const begun = halfDrawn || typing;
  // Without a grid there is nothing to align to
  const options = useMemo(() => ({ ...chosen, snap: chosen.snap && settings.grid !== null }), [chosen, settings.grid]);
  const size = useMemo(() => ({ width: settings.width * CELL, height: settings.height * CELL }), [settings.width, settings.height]);
  const stopped = saved.problem === 'stopped';
  const { peers, broken, hold, busy, finishing } = drawing.together;
  const taken = useMemo(() => new Map(peers.flatMap(({ holds, userId, busy }) => (holds ? [[holds, { userId, name: editors.find(({ id }) => id === userId)?.name || t.together.someone, busy }] as const] : []))), [peers, editors, t]);
  /** They have most likely received what isn't stored yet and store it themselves */
  const withOthers = peers.length > 0 && !broken;
  const finisher = peers.find((peer) => peer.finishing) ?? null;
  const held = picked?.id ?? null;
  const [working, workOn] = useWorking();
  useEffect(() => {
    hold(held);
    busy(held !== null && working === held);
  }, [hold, busy, held, working]);
  // Picked before it was known that somebody else is changing it
  useEffect(() => {
    if (!picked || !taken.get(picked.id)?.busy) return;
    endTyping();
    setPicked(null);
  }, [picked, taken]);
  const onTyping = useCallback((on: boolean) => {
    setTyping(on);
    if (on) workOn(held, TYPING_MS);
  }, [held, workOn]);
  // A short break of the line is nothing to talk about, and a problem with saving says more
  const apart = useDelayedFlag(broken && editors.length > 1 && !saved.problem, APART_AFTER_MS);
  // On a tablet the names of the areas would take half of the map
  useEffect(() => {
    if (!window.matchMedia(TABLET).matches) return;
    const ribbon = (small: boolean) => window.dispatchEvent(new CustomEvent('realm:ribbon-small', { detail: { small } }));
    ribbon(true);
    return () => void ribbon(false);
  }, []);
  useEffect(() => root.current?.querySelector<HTMLElement>('[data-draw-back]')?.focus({ preventScroll: true }), []);

  // Places a DM has put, moved or taken off on the finished map
  const { follow, current, currentSettings } = drawing;
  const onMap = map?.open && map.open.secret !== 'locked' ? map.marks : null;
  useEffect(() => {
    const { finished } = currentSettings();
    if (!onMap || !finished || stopped) return;
    const seen = finished.places ?? [];
    const followed = followMap(current(), seen, onMap, finished.pixels);
    const places = seenAfter(current(), seen, onMap, finished.pixels);
    if (followed.changed.length > 0 || followed.removed.length > 0) follow(followed, { finished: { ...finished, places } });
  }, [onMap, stopped, follow, current, currentSettings]);

  const leaving = useRef(false);
  const leave = async () => {
    if (leaving.current) return;
    leaving.current = true;
    endTyping();
    hand.current?.leave();
    const stored = await drawing.flush();
    leaving.current = false;
    if (stored) onClose();
    else setDialog('leave');
  };
  const askFirst = useRef(leave);
  askFirst.current = leave;
  const unsaved = saved.unsaved || begun;
  useEffect(() => {
    if (!unsaved) return;
    guard.current = () => void askFirst.current();
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => {
      guard.current = null;
      window.removeEventListener('beforeunload', warn);
    };
  }, [unsaved, guard]);

  const change = (changed: readonly DrawingPart[], removed: readonly string[] = []) => {
    if (!drawing.change(changed, removed)) showToast(t.page.full, 'danger');
  };
  const remove = () => {
    const part = picked && drawing.current().find(({ id }) => id === picked.id);
    if (!part || part.locked) return;
    if (picked.opening && part.kind === 'room') change([{ ...part, openings: part.openings.filter(({ id }) => id !== picked.opening) }]);
    else change([], [part.id]);
    setPicked(null);
  };
  const pickedThing = () => {
    const part = picked && drawing.current().find(({ id }) => id === picked.id);
    return part && isThing(part) ? part : null;
  };
  const copy = () => {
    const part = pickedThing();
    if (!part) return;
    const { locked: _locked, shownIn: _shownIn, ...open } = part;
    const beside = { ...moved(open, COPY_BESIDE, COPY_BESIDE), id: crypto.randomUUID(), order: Math.min(DRAWING_LIMITS.order, part.order + 1) };
    change([beside]);
    setPicked({ id: beside.id });
  };
  const turn = (by: number) => {
    const part = pickedThing();
    if (tool === 'object' || tool === 'label') setOptions((before) => ({ ...before, [tool]: { ...before[tool], turn: fullTurn(before[tool].turn + by) } }));
    else if (part && !part.locked) change([{ ...part, turn: fullTurn(part.turn + by) }]);
  };
  const choose = (next: ToolName) => {
    // The tool still is the old one here
    if (next !== tool) hand.current?.leave();
    setTool(next);
    setPicked(null);
    setOpen(true);
  };

  const changeOptions = (next: ToolOptions) => {
    if (next.room.shape !== chosen.room.shape) hand.current?.leave();
    setOptions(next);
  };

  const onKey = useRef((_event: KeyboardEvent) => {});
  onKey.current = (event) => {
    // The page has the focus once a button that held it is disabled, as "Redo" after the last step
    const here = event.target === document.body || (event.target instanceof Node && root.current?.contains(event.target));
    if (event.defaultPrevented || !here || dialog || stopped) return;
    const typing = event.target instanceof HTMLInputElement;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !typing && (key === 'z' || key === 'y')) {
      event.preventDefault();
      hand.current?.cancel();
      if (key === 'y' || event.shiftKey) drawing.redo?.();
      else drawing.undo?.();
    } else if ((event.ctrlKey || event.metaKey) && !typing && key === 'd' && pickedThing()) {
      event.preventDefault();
      copy();
    } else if (key === 'r' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
      turn(event.shiftKey ? -KEY_TURN : KEY_TURN);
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
          <Button variant="ghost" size="sm" data-draw-back="" aria-label={t.page.back} title={t.page.back} onClick={() => void leave()}>
            <Icon name="arrow-left" />
          </Button>
          <h2 className="truncate px-1.5 font-serif text-base font-bold text-heading">{title}</h2>
          <SavedMark lang={lang} saved={saved} begun={begun || peers.some((peer) => peer.busy)} />
          {peers.length > 0 && <CollabAvatars people={peers.map(({ userId }) => userId)} editors={editors} label={t.together.drawing} someone={t.together.someone} />}
          {wide && (
            <>
              <Button variant="ghost" size="sm" aria-label={t.page.undo} title={t.page.undo} disabled={!drawing.undo || stopped} onClick={() => drawing.undo?.()}>
                <Icon name="undo" />
              </Button>
              <Button variant="ghost" size="sm" aria-label={t.page.redo} title={t.page.redo} disabled={!drawing.redo || stopped} onClick={() => drawing.redo?.()}>
                <Icon name={mapIcon('redo')} />
              </Button>
              <Button variant="ghost" size="sm" aria-label={t.page.settings} title={t.page.settings} disabled={stopped} onClick={() => setDialog('settings')}>
                <Icon name="settings" />
              </Button>
              <Button variant="primary" size="sm" className="ml-1" disabled={stopped} onClick={() => {
                  hand.current?.leave();
                  setDialog('finish');
                }}
              >
                {t.finish.button}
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
          title={title}
          size={size}
          settings={settings}
          parts={drawing.parts}
          current={drawing.current}
          tool={wide && !stopped ? tool : null}
          options={options}
          picked={picked}
          taken={taken}
          together={drawing.together}
          onPicked={(found) => setPicked(found && taken.get(found.id)?.busy ? null : found)}
          onDone={(changed, removed) => {
            change(changed, removed);
            // Every place stands on the map once, so the next one is chosen anew
            if (tool === 'place') setOptions((before) => ({ ...before, place: { nodeId: null } }));
          }}
          graph={graph}
          onFull={() => showToast(t.page.rubbedFull, 'info')}
          onBegun={setHalfDrawn}
          hand={hand}
          look={look}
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
                <DrawPanel
                  lang={lang}
                  tool={tool}
                  options={options}
                  onOptions={changeOptions}
                  settings={settings}
                  drawing={drawing}
                  picked={picked}
                  world={{ access, graph, reloadGraph }}
                  onRemove={remove}
                  onCopy={copy}
                  onChange={(part) => {
                    workOn(part.id, SETTING_MS);
                    change([part]);
                  }}
                  onTyping={onTyping}
                  onHide={(of, on) => {
                    if (!picked) return;
                    workOn(picked.id, SETTING_MS);
                    if (!drawing.hide(picked.id, of, on)) showToast(t.page.full, 'danger');
                  }}
                />
              </div>
            )}
          </section>
        )}
        {(saved.problem || saved.room === 'tight' || apart || finisher) && (
          <div className="realm-map__notes">
            {(saved.problem || saved.room === 'tight') && <Alert tone={saved.problem && saved.problem !== 'waiting' ? 'danger' : 'warning'}>{t.saving[saved.problem ?? 'tight']}</Alert>}
            {finisher && dialog !== 'finish' && <Alert>{formatMessage(t.together.finishing, { name: nameOf(finisher.userId) })}</Alert>}
            {apart && <Alert tone="warning">{t.together.apart}</Alert>}
          </div>
        )}
        {dialog === 'settings' && (
          <DrawingDialog
            lang={lang}
            access={access}
            graph={graph}
            reloadGraph={reloadGraph}
            current={settings}
            finished={map !== null}
            onClose={() => setDialog(null)}
            onDone={(next) => {
              drawing.setUp(next);
              setDialog(null);
            }}
          />
        )}
        {dialog === 'finish' && (
          <FinishDialog
            lang={lang}
            access={access}
            source={source}
            drawing={drawing}
            graph={graph}
            settings={settings}
            marks={onMap}
            title={title}
            finisher={finisher && nameOf(finisher.userId)}
            onBusy={finishing}
            onClose={() => setDialog(null)}
            onShow={(part) => {
              const { left, right, top, bottom } = boundsOf(part);
              choose('select');
              setPicked({ id: part.id });
              setDialog(null);
              look.current?.({ x: (left + right) / 2, y: (top + bottom) / 2 });
            }}
            onFinished={onFinished}
          />
        )}
        {dialog === 'leave' && (
          <Dialog
            open
            title={t.saving.leaveTitle}
            closeLabel={t.saving.stay}
            onClose={() => setDialog(null)}
            footer={
              <>
                <Button variant="danger" className="mr-auto" onClick={onClose}>
                  {withOthers ? t.saving.leaveAnyway : t.saving.leave}
                </Button>
                <Button variant="primary" onClick={() => setDialog(null)}>
                  {t.saving.stay}
                </Button>
              </>
            }
          >
            <p className="text-sm text-fg">{withOthers ? t.saving.leaveWithOthers : t.saving.leaveText}</p>
          </Dialog>
        )}
      </div>
    </div>
  );
}
