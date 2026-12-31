/**
 * "Done" in the editor (plan 20261224_plan_map_drawing.md, section 4; redesign,
 * stage 8), a page over the drawing: shows
 * what players will see, names what a secret may be told by, and paints and
 * stores the map with progress and a way to stop.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import ChoiceRows from '../../base/ChoiceRows';
import Icon, { type IconName } from '../../base/Icon';
import HeadPicture from '../../base/HeadPicture';
import ProgressBar from '../../base/ProgressBar';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapDrawing';
import { sendDrawingAction } from '../../../lib/maps/drawing/client';
import type { OpenableDrawing } from '../../../lib/maps/drawing/drawings';
import { finishDrawing, FinishConflictError, FinishOverwritesError, FinishUnknownError, pictureScene, replacedBy, roadQuestions, type FinishResult } from '../../../lib/maps/drawing/finish';
import { isObjectId } from '../../../lib/maps/drawing/objects';
import { paintDrawing } from '../../../lib/maps/drawing/paint';
import { DRAWING_LIMITS, type DrawingPart } from '../../../lib/maps/drawing/parts';
import { placesOf, type Overwritten } from '../../../lib/maps/drawing/places';
import type { DrawingSettings } from '../../../lib/maps/drawing/settings';
import { openTextures } from '../../../lib/maps/drawing/textures';
import { doorsIntoSecret, heldBack, hiddenWithSecret, placesHeldBack, reachingIntoSecret, type HeldPart } from '../../../lib/maps/drawing/visible';
import type { MapMarks } from '../../../lib/maps/marks';
import { drawSheet, SHEET_RIM, type SheetPictures } from '../../../lib/maps/view/draw';
import { sheetPictures } from '../../../lib/maps/view/sheet';
import { questionKey, type RoadQuestion } from '../../../lib/maps/drawing/roads';
import { MapUploadError } from '../../../lib/maps/upload';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import type { WorldGraph } from '../../../lib/world';
import type { MapAccess } from '../OpenMapPage';
import type { DrawingInHand } from './useDrawing';

interface FinishPageProps {
  lang: Locale;
  access: MapAccess;
  source: OpenableDrawing;
  drawing: DrawingInHand;
  graph: WorldGraph | null;
  settings: DrawingSettings;
  /** What stands on the finished map now; null before there is one, or when its hidden part can't be read */
  marks: MapMarks | null;
  title: string;
  /** Another DM who finishes it at the moment */
  finisher: string | null;
  /** While it runs, the others see it */
  onBusy: (busy: boolean) => void;
  onClose: () => void;
  /** Leaves the page and shows a part it names */
  onShow: (part: DrawingPart) => void;
  onFinished: (mapId: string) => Promise<void>;
}

const PREVIEW = { width: 1200, height: 640 } as const;
/** Parchment around it, in pixels of the canvas, as around the maps of the overview */
const RIM = 22;
/** Materials arrive one by one, and a large drawing takes a second to paint: they wait for each other this long */
const GATHER_MS = 150;

/** The players' picture, small, from the same painter as the finished one */
function Preview({ settings: { width, height, ground }, parts, label }: { settings: DrawingSettings; parts: readonly DrawingPart[]; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // Only what is seen: "Done" itself changes the settings and must not paint it again
  const scene = useMemo(() => pictureScene({ width, height, ground }, parts), [width, height, ground, parts]);
  const scale = Math.min(PREVIEW.width / scene.width, PREVIEW.height / scene.height);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    let closed = false;
    let sheet: SheetPictures | null = null;
    const paint = () => {
      context.reset();
      const map = { x: RIM, y: RIM, width: Math.round(scene.width * scale), height: Math.round(scene.height * scale) };
      context.save();
      context.beginPath();
      context.rect(map.x, map.y, map.width, map.height);
      context.clip();
      paintDrawing(context, scene, { x: -RIM / scale, y: -RIM / scale, scale }, textures.get);
      context.restore();
      if (sheet) drawSheet(context, sheet, scene, { x: -RIM / scale, y: -RIM / scale, scale, width: map.width + 2 * RIM, height: map.height + 2 * RIM, rim: RIM / SHEET_RIM }, 1);
    };
    let gathering: ReturnType<typeof setTimeout> | undefined;
    const arrived = () => {
      clearTimeout(gathering);
      gathering = setTimeout(paint, GATHER_MS);
    };
    const textures = openTextures(arrived, () => undefined);
    paint();
    // Without the parchment the picture stands alone
    sheetPictures().then(
      (pictures) => {
        if (closed) return;
        sheet = pictures;
        arrived();
      },
      () => console.error('[maps] Loading the parchment failed'),
    );
    return () => {
      closed = true;
      clearTimeout(gathering);
      textures.close();
    };
  }, [scene, scale]);
  return <canvas ref={canvas} role="img" aria-label={label} width={Math.round(scene.width * scale) + 2 * RIM} height={Math.round(scene.height * scale) + 2 * RIM} className="realm-draw-finish__picture" />;
}

/** Something to look at once more: what it is, what it means for players, and the way there */
function Look({ icon, title, text, children }: { icon: IconName; title: string; text: string; children: ReactNode }) {
  return (
    <li className="realm-draw-finish__row">
      <Icon name={icon} />
      <div className="min-w-0 flex-1">
        <strong className="block wrap-anywhere">{title}</strong>
        <small className="block text-xs text-fg-secondary">{text}</small>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4">{children}</div>
      </div>
    </li>
  );
}

export default function FinishPage({ lang, access, source, drawing, graph, settings, marks, title, finisher, onBusy, onClose, onShow, onFinished }: FinishPageProps) {
  const { finish: t, page, objects, together } = getTranslations(lang).mapDrawing;
  const stop = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<{ stored: number; files: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Roads whose changes on the map give way to the drawing: a question that comes up later is not answered yet */
  const [givingWay, setGivingWay] = useState<ReadonlySet<string>>(new Set());
  /** Changes on the map this browser had not heard of yet */
  const [late, setLate] = useState<readonly Overwritten[]>([]);
  useEffect(() => setLate([]), [marks]);
  const busy = progress !== null;
  useEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);
  // Leaving the page stops it
  useEffect(() => () => stop.current?.abort(), []);

  const { parts } = drawing;
  const isSeen = (nodeId: string) => graph?.byId.get(nodeId)?.visibility === 'party';
  const held = useMemo(() => heldBack(parts), [parts]);
  const missing = useMemo(() => placesHeldBack(parts), [parts]);
  const seenPlaces = placesOf(parts).filter(({ nodeId }) => isSeen(nodeId) && !missing.has(nodeId)).length;
  const replaced = useMemo(() => {
    const now = marks ? replacedBy(settings, parts, marks) : [];
    return [...now, ...late.filter(({ nodeId }) => !now.some((other) => other.nodeId === nodeId))];
  }, [marks, settings, parts, late]);
  const [questions, setQuestions] = useState<readonly RoadQuestion[]>([]);
  useEffect(() => {
    if (!marks) return setQuestions([]);
    let active = true;
    roadQuestions(source.id, settings, parts, marks).then(
      (found) => active && setQuestions(found),
      (err: unknown) => console.error('[maps] Comparing roads with the map failed:', err instanceof Error ? err.name : 'unknown'),
    );
    return () => void (active = false);
  }, [marks, settings, parts, source.id]);
  const replaceRoads = questions.every((question) => givingWay.has(questionKey(question)));
  const notes = useMemo(
    () => [
      ...reachingIntoSecret(parts).map((part) => ({ note: 'reaching', icon: 'eye', part, title: t.reaching, text: t.reachingText }) as const),
      ...[...new Set(doorsIntoSecret(parts).map(({ room }) => room))].map((part) => ({ note: 'doors', icon: 'log-out', part, title: t.doors, text: t.doorsText }) as const),
      ...hiddenWithSecret(parts).map((part) => ({ note: 'hidden', icon: 'eye-off', part, title: t.hidden, text: t.hiddenText }) as const),
    ],
    [parts, t],
  );
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const placeName = (nodeId: string) => graph?.byId.get(nodeId)?.payload.title ?? t.placeUnknown;
  const nameOf = (part: DrawingPart) => (part.kind === 'room' ? part.name || t.unnamed : part.kind === 'place' ? placeName(part.nodeId) : part.kind === 'label' ? part.text : part.kind === 'object' && isObjectId(part.asset) ? objects[part.asset] : t.parts[part.kind]);

  const show = ({ part, rooms }: HeldPart, on: boolean) => {
    const { shownIn, ...rest } = part;
    const others = (shownIn ?? []).filter((id) => !rooms.includes(id));
    const next = on ? [...rooms, ...others].slice(0, DRAWING_LIMITS.shownIn) : others;
    if (!drawing.change([next.length > 0 ? { ...rest, shownIn: next } : rest])) showToast(page.full, 'warning');
  };

  const problemText = (err: unknown): string => {
    if (err instanceof FinishConflictError) return t.conflict;
    if (err instanceof FinishUnknownError) return t.unknown;
    if (!(err instanceof MapUploadError)) return t.failed;
    return err.problem === 'stopped' ? t.stopped : err.message || (err.problem === 'full' ? t.full : t.failed);
  };
  const roadName = ({ name, kind }: Pick<RoadQuestion, 'name' | 'kind'>) => name ?? t.roadKinds[kind];
  const tellRoads = (roads: FinishResult['roads']) => {
    if (!roads) return;
    const { taken, hidden, left, waiting, hiddenAgain } = roads;
    const names = (some: Parameters<typeof roadName>[0][]) => new Intl.ListFormat(lang).format(some.map(roadName));
    const text = taken === 1 ? (hidden > 0 ? t.takenOneHidden : t.takenOne) : hidden === 0 ? t.takenMany : hidden === taken ? t.takenAllHidden : t.takenSomeHidden;
    if (taken > 0) showToast(formatMessage(text, { count: taken, hidden }));
    if (hiddenAgain.length > 0) showToast(formatMessage(t.hiddenAgain, { names: names(hiddenAgain) }), 'warning');
    if (waiting.length > 0) showToast(formatMessage(t.roadsLate, { names: names(waiting) }), 'warning');
    if (left > 0) showToast(formatMessage(left === 1 ? t.leftOne : t.leftMany, { count: left }), 'warning');
  };
  const go = async () => {
    const controller = new AbortController();
    stop.current = controller;
    setProblem(null);
    setProgress({ stored: 0, files: 1 });
    try {
      // Also what others have drawn a moment ago, so that the kept copy is what the map shows
      if (!(await drawing.flush())) {
        setProgress(null);
        return setProblem(t.unsaved);
      }
      const { mapId, finished, outcome, placed, marked, followed, replacedLate, roads } = await finishDrawing({ campaignId: access.campaignId, drawing: source, settings: drawing.currentSettings(), parts: drawing.current(), agreed: replaced, roadAnswers: new Map(questions.map((question) => [questionKey(question), replaceRoads ? 'replace' : 'keep'])) }, access.keys, access.identity, { signal: controller.signal, onProgress: ({ stored, files }) => setProgress({ stored, files }) });
      if (outcome !== 'same' || JSON.stringify(finished) !== JSON.stringify(drawing.currentSettings().finished)) drawing.follow(followed, { finished });
      if (outcome !== 'same') {
        // The state to go back to is a copy of what is stored, also of what others drew while the first save ran; the map is right without it
        if (await drawing.flush()) await sendDrawingAction(access.campaignId, { action: 'copy', drawingId: source.id }).catch((err: unknown) => console.error('[maps] Keeping a copy of a drawing failed:', err instanceof Error ? err.name : 'unknown'));
      }
      await onFinished(mapId);
      if (replacedLate.length > 0) showToast(formatMessage(t.replacedLate, { names: new Intl.ListFormat(lang).format(replacedLate.map(({ nodeId }) => placeName(nodeId))) }), 'warning');
      if (!marked) showToast(formatMessage(t.placesLost, { title }), 'warning');
      else showToast(outcome === 'new' ? formatMessage(placed ? t.made : t.placeLost, { title }) : t[outcome], placed ? 'success' : 'warning');
      tellRoads(roads);
    } catch (err) {
      if (err instanceof FinishOverwritesError) {
        setLate(err.places);
        setProgress(null);
        return setProblem(t.replacedNow);
      }
      console.error('[maps] Finishing a map failed:', err instanceof Error ? err.name : 'unknown');
      setProblem(problemText(err));
      setProgress(null);
    }
  };

  const look = (part: DrawingPart) => (
    <Button variant="ghost" aria-label={formatMessage(t.show, { name: nameOf(part) })} onClick={() => onShow(part)}>
      {t.look}
    </Button>
  );
  return (
    // eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- Escape goes back to the drawing; everything in here has its own controls
    <div
      className="realm-map-page realm-draw-finish"
      onKeyDown={(event) => {
        // While it runs only the stop button ends it
        if (event.key !== 'Escape' || event.defaultPrevented || busy) return;
        event.preventDefault();
        onClose();
      }}
    >
      <HeadPicture id="place-map-table" />
      <header className="realm-on-picture">
        <h2 ref={heading} tabIndex={-1} className="font-serif text-4xl font-medium text-heading outline-none">
          {t.title}
        </h2>
        <p className="mt-2 max-w-prose text-fg">{source.mapId === null ? t.first : t.again}</p>
      </header>
      <div className="realm-draw-finish__columns">
        <section className="min-w-0 space-y-3">
          <h3 className="realm-on-picture font-serif text-2xl font-medium text-heading">{t.preview}</h3>
          <Preview settings={settings} parts={parts} label={t.preview} />
          {seenPlaces > 0 && <p className="text-sm text-fg-secondary">{t.withPlaces}</p>}
        </section>
        <div className="min-w-0 space-y-5">
          {!busy && replaced.length > 0 && (
            <Alert tone="warning" title={t.replaced}>
              <p>{t.replacedText}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {replaced.map(({ nodeId, how }) => (
                  <li key={nodeId}>{formatMessage(t.replacing[how], { name: placeName(nodeId) })}</li>
                ))}
              </ul>
            </Alert>
          )}
          {!busy && questions.length > 0 && (
            <section className="space-y-3">
              <h3 className="realm-on-picture font-serif text-2xl font-medium text-heading">{t.roads}</h3>
              <ul className="list-disc space-y-1 pl-5">
                {questions.map((question) => (
                  <li key={questionKey(question)}>{formatMessage(question.how === 'changed' ? t.roadChanged : t.roadGone, { name: roadName(question) })}</li>
                ))}
              </ul>
              <ChoiceRows
                label={t.roadsText}
                value={replaceRoads ? 'replace' : 'keep'}
                onChange={(choice) => setGivingWay(new Set(choice === 'replace' ? questions.map(questionKey) : []))}
                options={[
                  { value: 'keep', label: t.roadsKeep, detail: t.roadsKeepText },
                  { value: 'replace', label: t.roadsReplace, detail: t.roadsReplaceText },
                ]}
              />
            </section>
          )}
          {!busy && notes.length + held.length > 0 && (
            <section className="space-y-3">
              <h3 className="realm-on-picture font-serif text-2xl font-medium text-heading">{t.secrets}</h3>
              <ul className="realm-surface realm-list-rule px-4">
                {notes.map(({ note, icon, part, title: said, text }) => (
                  <Look key={`${note}-${part.id}`} icon={icon} title={formatMessage(said, { name: nameOf(part) })} text={text}>
                    {look(part)}
                  </Look>
                ))}
                {held.map((entry) => (
                  <Look key={`held-${entry.part.id}`} icon={entry.part.kind === 'place' ? 'map-pin' : 'eye-off'} title={formatMessage(t.held, { name: nameOf(entry.part) })} text={t.heldText}>
                    <Checkbox checked={entry.shown} onChange={(on) => show(entry, on)} label={entry.part.kind === 'place' && !isSeen(entry.part.nodeId) ? t.heldDm : t.heldShow} />
                    {look(entry.part)}
                  </Look>
                ))}
              </ul>
            </section>
          )}
          {problem && <Alert tone="danger">{problem}</Alert>}
          {!busy && finisher !== null && <Alert>{formatMessage(together.finishing, { name: finisher })}</Alert>}
          {busy ? (
            <Alert
              tone="warning"
              icon="hourglass"
              title={t.progressLabel}
              action={
                <Button variant="ghost" onClick={() => stop.current?.abort()}>
                  {t.stop}
                </Button>
              }
            >
              <ProgressBar label={t.progressLabel} value={progress.stored} max={progress.files} caption={progress.stored === 0 ? t.preparing : formatMessage(t.progress, { stored: progress.stored, files: progress.files })} />
            </Alert>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-3">
              <Button variant="ghost" onClick={onClose}>
                {t.goOn}
              </Button>
              <Button variant="primary" disabled={finisher !== null} onClick={() => void go()}>
                {t.go}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
