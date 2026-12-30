/**
 * The editor of drawn maps over the whole page (plan
 * 20261224_plan_map_drawing.md, step 6; redesign, stage 8): a few groups of
 * tools at the left, what they can be set to at the right. Loaded only when
 * someone opens it. Phones show the drawing only.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon, { type IconName } from '../../base/Icon';
import Tabs, { tabPanelProps } from '../../base/Tabs';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapDrawing';
import { mapIcon } from '../../../lib/icons/maps';
import { FIRST_OPTIONS, type Hand, type ToolName, type ToolOptions } from '../../../lib/maps/drawing/hand';
import type { OpenableDrawing } from '../../../lib/maps/drawing/drawings';
import type { CellPoint } from '../../../lib/maps/drawing/outline';
import { DRAWING_LIMITS, type DrawingPart } from '../../../lib/maps/drawing/parts';
import { followMap, seenAfter } from '../../../lib/maps/drawing/places';
import { boundsOf, fullTurn, isThing, moved, type Picked } from '../../../lib/maps/drawing/shapes';
import { saveMark, type SaveState } from '../../../lib/maps/drawing/saving';
import { showToast } from '../../../lib/ui/toast';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import type { WorldGraph } from '../../../lib/world';
import styles from '../../../styles/map-drawing.late.css?url';
import { later } from '../../base/Later';
import MapPage, { MapPanel, MapToolButton } from '../MapPage';
import type { MapAccess } from '../OpenMapPage';
import type { MapItem } from '../MapsApp';
import { useWide } from '../../../lib/ui/useWide';
import DrawCanvas, { CELL, endTyping } from './DrawCanvas';
import DrawPanel from './DrawPanel';
import { useDrawing, useSaver } from './useDrawing';

/** By address, so that the overview starts without them (src/lib/ui/lateStyles.ts) */
export { styles };

type GroupName = 'select' | 'ground' | 'build' | 'objects' | 'write' | 'erase';
/** What stands together behind one symbol; several tools of a group are tabs of its panel */
const GROUPS: readonly { name: GroupName; icon: IconName; tools: readonly ToolName[] }[] = [
  { name: 'select', icon: mapIcon('pointer'), tools: ['select'] },
  { name: 'ground', icon: mapIcon('brush'), tools: ['ground', 'water', 'path'] },
  { name: 'build', icon: 'castle', tools: ['room', 'wall', 'door'] },
  { name: 'objects', icon: 'armchair', tools: ['object'] },
  { name: 'write', icon: 'type', tools: ['label', 'place'] },
  { name: 'erase', icon: mapIcon('eraser'), tools: ['erase'] },
];
const groupOf = (tool: ToolName) => GROUPS.find(({ tools }) => tools.includes(tool)) ?? GROUPS[0];
/** Ids of the tabs and their panel */
const TABS = 'realm-draw';
const FinishPage = later(() => import('./FinishPage'));
const DrawingDialog = later(() => import('./DrawingDialog'));

interface DrawPageProps {
  lang: Locale;
  access: MapAccess;
  drawing: OpenableDrawing;
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  /** Set while something is not stored: asks before leaving, for the browser's way back */
  guard: RefObject<(() => void) | null>;
  /** The finished map it made */
  map: MapItem | null;
  items: readonly MapItem[];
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
    <MapPage back={{ label: t.back, run: onClose }}>
      <div className="realm-map realm-draw">
        <div className="realm-map__notes">
          {waiting && (
            <p className="realm-map__loading realm-map-panel" role="status">
              <Icon name="loader" className="animate-spin text-accent" />
              {t.loading}
            </p>
          )}
          {open === 'failed' && <Alert tone="danger">{t.loadFailed}</Alert>}
        </div>
      </div>
    </MapPage>
  );
}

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
    <span className="hidden items-center gap-1.5 sm:flex">
      {mark === 'saved' && <Icon name="check" />}
      {t[mark]}
    </span>
  );
}

function Editor({ items, lang, access, drawing: source, map, onFinished, graph, reloadGraph, guard, onClose, open: opened }: DrawPageProps & { open: Parameters<typeof useDrawing>[1] }) {
  const t = getTranslations(lang).mapDrawing;
  const wide = useWide();
  const root = useRef<HTMLDivElement>(null);
  const hand = useRef<Hand | null>(null);
  const look = useRef<((point: CellPoint) => void) | null>(null);
  const drawing = useDrawing(access.campaignId, opened);
  const { saved, settings } = drawing;
  const title = map?.title ?? settings.title;
  const [tool, setTool] = useState<ToolName>(() => (settings.cell && (settings.cell.unit === 'mi' || settings.cell.value > ROOMS_UP_TO_FEET) ? 'ground' : 'room'));
  const [dialog, setDialog] = useState<'settings' | 'finish' | 'leave' | null>(null);
  const [chosen, setOptions] = useState(FIRST_OPTIONS);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [open, setOpen] = useState(true);
  const [halfDrawn, setHalfDrawn] = useState(false);
  const [typing, setTyping] = useState(false);
  const begun = halfDrawn || typing;
  // Without a grid there is nothing to align to
  const options = useMemo(() => ({ ...chosen, snap: chosen.snap && settings.grid !== null }), [chosen, settings.grid]);
  const size = useMemo(() => ({ width: settings.width * CELL, height: settings.height * CELL }), [settings.width, settings.height]);
  const stopped = saved.problem === 'stopped';
  useEffect(() => root.current?.querySelector<HTMLElement>('[data-map-back]')?.focus({ preventScroll: true }), []);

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
  /** A group opens with the tool last used in it */
  const lastOf = useRef<Partial<Record<GroupName, ToolName>>>({});
  const choose = (next: ToolName) => {
    // The tool still is the old one here
    if (next !== tool) hand.current?.leave();
    lastOf.current[groupOf(next).name] = next;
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

  const group = groupOf(tool);
  const closeFinish = () => {
    setDialog(null);
    // The page below takes the focus once it is no longer covered
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[data-draw-finish]')?.focus({ preventScroll: true }));
  };
  const fields = (
    <DrawPanel lang={lang} tool={tool} options={options} onOptions={changeOptions} settings={settings} drawing={drawing} picked={picked} world={{ access, graph, reloadGraph }} onRemove={remove} onCopy={copy} onChange={(part) => change([part])} onTyping={setTyping} onHide={(of, on) => picked && !drawing.hide(picked.id, of, on) && showToast(t.page.full, 'danger')} />
  );
  return (
    <>
      <MapPage
        ref={root}
        covered={dialog === 'finish'}
        back={{ label: t.page.back, run: () => void leave() }}
        title={title}
        line={<SavedMark lang={lang} saved={saved} begun={begun} />}
        phoneLine={t.page.small}
        tools={
          wide && (
            <>
              <Button variant="ghost" aria-label={t.page.undo} title={t.page.undo} disabled={!drawing.undo || stopped} onClick={() => drawing.undo?.()}>
                <Icon name="undo" />
              </Button>
              <Button variant="ghost" aria-label={t.page.redo} title={t.page.redo} disabled={!drawing.redo || stopped} onClick={() => drawing.redo?.()}>
                <Icon name={mapIcon('redo')} />
              </Button>
              <MapToolButton icon="settings" label={t.page.settings} name="settings" disabled={stopped} onClick={() => setDialog('settings')} />
              <Button
                variant="primary"
                className="ml-2"
                data-draw-finish=""
                disabled={stopped}
                onClick={() => {
                  hand.current?.leave();
                  setDialog('finish');
                }}
              >
                {t.finish.button}
              </Button>
            </>
          )
        }
        side={
          wide &&
          open && (
            <MapPanel title={t.groups[group.name]} closeLabel={t.page.closePanel} onClose={() => setOpen(false)} id="tool">
              {group.tools.length > 1 && <Tabs label={t.groups[group.name]} idPrefix={TABS} tabs={group.tools.map((id) => ({ id, label: t.tools[id] }))} value={tool} onChange={choose} />}
              <div className="realm-draw-fields" {...(group.tools.length > 1 ? tabPanelProps(TABS, tool, true) : {})}>
                {fields}
              </div>
            </MapPanel>
          )
        }
      >
        {wide && (
          <div className="realm-draw-tools realm-surface" role="toolbar" aria-label={t.page.tools}>
            {GROUPS.map(({ name, icon, tools }) => (
              <button key={name} type="button" className={group.name === name ? 'realm-draw-tool realm-chosen' : 'realm-draw-tool'} aria-pressed={group.name === name} onClick={() => choose(group.name === name ? tool : (lastOf.current[name] ?? tools[0]))}>
                <Icon name={icon} />
                {t.groups[name]}
              </button>
            ))}
          </div>
        )}
        <div className="realm-map realm-draw">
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
            onPicked={setPicked}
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
          {(saved.problem || saved.room === 'tight') && (
            <div className="realm-map__notes">
              <Alert tone={saved.problem && saved.problem !== 'waiting' ? 'danger' : 'warning'}>{t.saving[saved.problem ?? 'tight']}</Alert>
            </div>
          )}
        </div>
      </MapPage>
      {dialog === 'settings' && (
        <DrawingDialog
          lang={lang}
          access={access}
          graph={graph}
          reloadGraph={reloadGraph}
          items={items}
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
        <FinishPage
          lang={lang}
          access={access}
          source={source}
          drawing={drawing}
          graph={graph}
          settings={settings}
          marks={onMap}
          title={title}
          onClose={closeFinish}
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
                {t.saving.leave}
              </Button>
              <Button variant="primary" onClick={() => setDialog(null)}>
                {t.saving.stay}
              </Button>
            </>
          }
        >
          <p className="text-sm text-fg">{t.saving.leaveText}</p>
        </Dialog>
      )}
    </>
  );
}
