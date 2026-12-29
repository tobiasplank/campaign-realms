/**
 * "Done" in the editor (plan 20261224_plan_map_drawing.md, section 4): shows
 * what players will see, names what a secret may be told by, and paints and
 * stores the map with progress and a way to stop.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import Dialog from '../../base/Dialog';
import ProgressBar from '../../base/ProgressBar';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapDrawing';
import { sendDrawingAction } from '../../../lib/maps/drawing/client';
import type { OpenableDrawing } from '../../../lib/maps/drawing/drawings';
import { finishDrawing, FinishConflictError, FinishOverwritesError, FinishUnknownError, pictureScene, replacedBy } from '../../../lib/maps/drawing/finish';
import { isObjectId } from '../../../lib/maps/drawing/objects';
import { paintDrawing } from '../../../lib/maps/drawing/paint';
import { DRAWING_LIMITS, type DrawingPart } from '../../../lib/maps/drawing/parts';
import { placesOf, type Overwritten } from '../../../lib/maps/drawing/places';
import type { DrawingSettings } from '../../../lib/maps/drawing/settings';
import { openTextures } from '../../../lib/maps/drawing/textures';
import { doorsIntoSecret, heldBack, hiddenWithSecret, placesHeldBack, reachingIntoSecret, type HeldPart } from '../../../lib/maps/drawing/visible';
import type { MapMarks } from '../../../lib/maps/marks';
import { MapUploadError } from '../../../lib/maps/upload';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import type { WorldGraph } from '../../../lib/world';
import type { MapAccess } from '../OpenMapPage';
import type { DrawingInHand } from './useDrawing';

interface FinishDialogProps {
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
  /** Closes the dialog and shows a part it names */
  onShow: (part: DrawingPart) => void;
  onFinished: (mapId: string) => Promise<void>;
}

const PREVIEW = { width: 1200, height: 640 } as const;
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
    const paint = () => {
      context.reset();
      paintDrawing(context, scene, { x: 0, y: 0, scale }, textures.get);
    };
    let gathering: ReturnType<typeof setTimeout> | undefined;
    const arrived = () => {
      clearTimeout(gathering);
      gathering = setTimeout(paint, GATHER_MS);
    };
    const textures = openTextures(arrived, () => undefined);
    paint();
    return () => {
      clearTimeout(gathering);
      textures.close();
    };
  }, [scene, scale]);
  return <canvas ref={canvas} role="img" aria-label={label} width={Math.round(scene.width * scale)} height={Math.round(scene.height * scale)} className="mx-auto max-h-80 max-w-full rounded-lg border border-line" />;
}

export default function FinishDialog({ lang, access, source, drawing, graph, settings, marks, title, finisher, onBusy, onClose, onShow, onFinished }: FinishDialogProps) {
  const { finish: t, page, objects, together } = getTranslations(lang).mapDrawing;
  const stop = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<{ stored: number; files: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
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
  const notes = useMemo(
    () =>
      [
        { text: t.reaching, parts: reachingIntoSecret(parts) },
        { text: t.doors, parts: [...new Set(doorsIntoSecret(parts).map(({ room }) => room))] },
        { text: t.hidden, parts: hiddenWithSecret(parts) },
      ].filter((note) => note.parts.length > 0),
    [parts, t],
  );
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
      const { mapId, finished, outcome, placed, marked, followed, replacedLate } = await finishDrawing({ campaignId: access.campaignId, drawing: source, settings: drawing.currentSettings(), parts: drawing.current(), agreed: replaced }, access.keys, access.identity, { signal: controller.signal, onProgress: ({ stored, files }) => setProgress({ stored, files }) });
      if (outcome !== 'same' || JSON.stringify(finished) !== JSON.stringify(drawing.currentSettings().finished)) drawing.follow(followed, { finished });
      if (outcome !== 'same') {
        // The state to go back to is a copy of what is stored, also of what others drew while the first save ran; the map is right without it
        if (await drawing.flush()) await sendDrawingAction(access.campaignId, { action: 'copy', drawingId: source.id }).catch((err: unknown) => console.error('[maps] Keeping a copy of a drawing failed:', err instanceof Error ? err.name : 'unknown'));
      }
      await onFinished(mapId);
      if (replacedLate.length > 0) showToast(formatMessage(t.replacedLate, { names: new Intl.ListFormat(lang).format(replacedLate.map(({ nodeId }) => placeName(nodeId))) }), 'warning');
      if (!marked) showToast(formatMessage(t.placesLost, { title }), 'warning');
      else showToast(outcome === 'new' ? formatMessage(placed ? t.made : t.placeLost, { title }) : t[outcome], placed ? 'success' : 'warning');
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

  return (
    <Dialog
      open
      size="lg"
      title={t.title}
      description={source.mapId === null ? t.first : t.again}
      closeLabel={getTranslations(lang).mapDrawing.setUp.cancel}
      // While it runs only the stop button ends it
      onClose={() => !busy && onClose()}
      footer={
        busy ? (
          <Button variant="secondary" onClick={() => stop.current?.abort()}>
            {t.stop}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              {getTranslations(lang).mapDrawing.setUp.cancel}
            </Button>
            <Button variant="primary" icon="check" disabled={finisher !== null} onClick={() => void go()}>
              {t.go}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-5">
        {!busy && finisher !== null && <Alert>{formatMessage(together.finishing, { name: finisher })}</Alert>}
        {!busy && replaced.length > 0 && (
          <Alert tone="warning">
            <p className="font-semibold">{t.replaced}</p>
            <p className="mt-1">{t.replacedText}</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {replaced.map(({ nodeId, how }) => (
                <li key={nodeId}>{formatMessage(t.replacing[how], { name: placeName(nodeId) })}</li>
              ))}
            </ul>
          </Alert>
        )}
        <div className="space-y-2">
          <p className="text-sm font-medium text-fg">{t.preview}</p>
          <Preview settings={settings} parts={parts} label={t.preview} />
          {seenPlaces > 0 && <p className="text-sm text-fg-muted">{t.withPlaces}</p>}
        </div>
        {!busy && held.length > 0 && (
          <Alert tone="info">
            <p className="font-semibold">{t.held}</p>
            <p className="mt-1">{t.heldText}</p>
            <ul className="mt-2 space-y-2">
              {held.map((entry) => (
                <li key={entry.part.id} className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <Checkbox checked={entry.shown} onChange={(on) => show(entry, on)} label={formatMessage(entry.part.kind === 'place' && !isSeen(entry.part.nodeId) ? t.heldDm : t.heldShow, { name: nameOf(entry.part) })} />
                  <button type="button" className="realm-details-link" aria-label={formatMessage(t.show, { name: nameOf(entry.part) })} onClick={() => onShow(entry.part)}>
                    {t.look}
                  </button>
                </li>
              ))}
            </ul>
          </Alert>
        )}
        {!busy && notes.length > 0 && (
          <Alert tone="warning">
            <p className="font-semibold">{t.secrets}</p>
            {notes.map((note) => (
              <div key={note.text} className="mt-2">
                <p>{note.text}</p>
                <ul className="mt-1 flex flex-wrap gap-2">
                  {note.parts.map((part) => (
                    <li key={part.id}>
                      <button type="button" className="realm-details-link" aria-label={formatMessage(t.show, { name: nameOf(part) })} onClick={() => onShow(part)}>
                        {nameOf(part)}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Alert>
        )}
        {busy && (
          <div role="status">
            <ProgressBar label={t.progressLabel} value={progress.stored} max={progress.files} caption={progress.stored === 0 ? t.preparing : formatMessage(t.progress, { stored: progress.stored, files: progress.files })} />
          </div>
        )}
        {problem && <Alert tone="danger">{problem}</Alert>}
      </div>
    </Dialog>
  );
}
