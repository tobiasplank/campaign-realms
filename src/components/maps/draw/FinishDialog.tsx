/**
 * "Done" in the editor (plan 20261224_plan_map_drawing.md, section 4): shows
 * what players will see, names what a secret may be told by, and paints and
 * stores the map with progress and a way to stop.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import ProgressBar from '../../base/ProgressBar';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapDrawing';
import { sendDrawingAction } from '../../../lib/maps/drawing/client';
import type { OpenableDrawing } from '../../../lib/maps/drawing/drawings';
import { finishDrawing, FinishConflictError, pictureScene } from '../../../lib/maps/drawing/finish';
import { isObjectId } from '../../../lib/maps/drawing/objects';
import { paintDrawing } from '../../../lib/maps/drawing/paint';
import type { DrawingPart } from '../../../lib/maps/drawing/parts';
import { placesOf } from '../../../lib/maps/drawing/places';
import type { DrawingSettings } from '../../../lib/maps/drawing/settings';
import { openTextures } from '../../../lib/maps/drawing/textures';
import { doorsIntoSecret, hiddenWithSecret, placesInSecret, reachingIntoSecret } from '../../../lib/maps/drawing/visible';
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
  title: string;
  onClose: () => void;
  /** Closes the dialog and shows a part it names */
  onShow: (part: DrawingPart) => void;
  onFinished: (mapId: string) => Promise<void>;
}

const PREVIEW = { width: 1200, height: 640 } as const;

/** The players' picture, small, from the same painter as the finished one */
function Preview({ settings, parts, label }: { settings: DrawingSettings; parts: readonly DrawingPart[]; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useMemo(() => pictureScene(settings, parts), [settings, parts]);
  const scale = Math.min(PREVIEW.width / scene.width, PREVIEW.height / scene.height);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const paint = () => {
      context.reset();
      paintDrawing(context, scene, { x: 0, y: 0, scale }, textures.get);
    };
    const textures = openTextures(paint, () => undefined);
    paint();
    return textures.close;
  }, [scene, scale]);
  return <canvas ref={canvas} role="img" aria-label={label} width={Math.round(scene.width * scale)} height={Math.round(scene.height * scale)} className="mx-auto max-h-80 max-w-full rounded-lg border border-line" />;
}

export default function FinishDialog({ lang, access, source, drawing, graph, settings, title, onClose, onShow, onFinished }: FinishDialogProps) {
  const { finish: t, objects } = getTranslations(lang).mapDrawing;
  const stop = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<{ stored: number; files: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = progress !== null;
  // Leaving the page stops it
  useEffect(() => () => stop.current?.abort(), []);

  const { parts } = drawing;
  const seenPlaces = placesOf(parts).filter(({ nodeId }) => graph?.byId.get(nodeId)?.visibility === 'party').length;
  const notes = useMemo(
    () =>
      [
        { text: t.reaching, parts: reachingIntoSecret(parts) },
        { text: t.doors, parts: [...new Set(doorsIntoSecret(parts).map(({ room }) => room))] },
        { text: t.hidden, parts: hiddenWithSecret(parts) },
        { text: t.places, parts: placesInSecret(parts).filter(({ nodeId }) => graph?.byId.get(nodeId)?.visibility === 'party') },
      ].filter((note) => note.parts.length > 0),
    [parts, graph, t],
  );
  const nameOf = (part: DrawingPart) => (part.kind === 'room' ? part.name || t.unnamed : part.kind === 'place' ? (graph?.byId.get(part.nodeId)?.payload.title ?? '') : part.kind === 'object' && isObjectId(part.asset) ? objects[part.asset] : t.parts[part.kind]);

  const problemText = (err: unknown): string => {
    if (err instanceof FinishConflictError) return t.conflict;
    if (!(err instanceof MapUploadError)) return t.failed;
    return err.problem === 'stopped' ? t.stopped : err.message || (err.problem === 'full' ? t.full : t.failed);
  };
  const go = async () => {
    const controller = new AbortController();
    stop.current = controller;
    setProblem(null);
    setProgress({ stored: 0, files: 1 });
    try {
      if (!(await drawing.flush())) {
        setProgress(null);
        return setProblem(t.unsaved);
      }
      const { mapId, finished, outcome, placed, marked, followed } = await finishDrawing({ campaignId: access.campaignId, drawing: source, settings: drawing.currentSettings(), parts: drawing.current() }, access.keys, access.identity, { signal: controller.signal, onProgress: ({ stored, files }) => setProgress({ stored, files }) });
      if (outcome !== 'same' || JSON.stringify(finished) !== JSON.stringify(drawing.currentSettings().finished)) drawing.follow(followed, { finished });
      if (outcome !== 'same') {
        // The state to go back to is a copy of what is stored; the map is right without it
        if (await drawing.flush()) await sendDrawingAction(access.campaignId, { action: 'copy', drawingId: source.id }).catch((err: unknown) => console.error('[maps] Keeping a copy of a drawing failed:', err instanceof Error ? err.name : 'unknown'));
      }
      await onFinished(mapId);
      if (!marked) showToast(formatMessage(t.placesLost, { title }), 'warning');
      else showToast(outcome === 'new' ? formatMessage(placed ? t.made : t.placeLost, { title }) : t[outcome], placed ? 'success' : 'warning');
    } catch (err) {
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
            <Button variant="primary" icon="check" onClick={() => void go()}>
              {t.go}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <p className="text-sm font-medium text-fg">{t.preview}</p>
          <Preview settings={settings} parts={parts} label={t.preview} />
          {seenPlaces > 0 && <p className="text-sm text-fg-muted">{t.withPlaces}</p>}
        </div>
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
