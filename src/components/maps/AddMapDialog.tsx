/**
 * Uploading a map (plan 09, building plan 5): the picture is checked and
 * measured before anything starts, then cut, locked and sent with progress
 * and a way to stop. A new map is for DM roles only until one shows it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import ProgressBar from '../base/ProgressBar';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { fetchMapStorage, type MapStorage } from '../../lib/maps/client';
import { estimatedBytes } from '../../lib/maps/files';
import type { ListedMap } from '../../lib/maps/overview';
import { MAP_PICTURE_TYPES } from '../../lib/maps/pictureHead';
import { createMap } from '../../lib/maps/store';
import { MAP_EDGE_MAX, storedSize, type MapSize } from '../../lib/maps/tiles';
import { checkMapFile, MAP_SOURCE_LIMITS, MapUploadError } from '../../lib/maps/upload';
import { formatBytes } from '../../lib/storage/quota';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { WorldGraph } from '../../lib/world';
import MapFields, { type MapDetails } from './MapFields';
import type { MapAccess } from './OpenMapPage';

interface AddMapDialogProps {
  lang: Locale;
  access: MapAccess;
  items: readonly ListedMap[];
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  /** Place the new map shows, chosen in its window */
  placeId: string | null;
  /** The other ways to a new map; missing while they are not for members */
  ways?: ReactNode;
  onClose: () => void;
  onAdded: (id: string) => Promise<void>;
}

interface Chosen {
  file: File;
  size: MapSize;
}

export default function AddMapDialog({ lang, access, items, graph, reloadGraph, placeId, ways, onClose, onAdded }: AddMapDialogProps) {
  const t = getTranslations(lang).maps.form;
  const input = useRef<HTMLInputElement>(null);
  const upload = useRef<AbortController | null>(null);
  const [details, setDetails] = useState<MapDetails>(() => ({ title: (placeId && graph?.byId.get(placeId)?.payload.title) || '', folder: '', placeId }));
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [storage, setStorage] = useState<MapStorage | null>(null);
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ stored: number; files: number } | 'preparing' | null>(null);

  useEffect(() => {
    fetchMapStorage(access.campaignId)
      .then(setStorage)
      .catch((err: unknown) => console.error('[maps] Loading the room for maps failed:', err instanceof Error ? err.name : 'unknown'));
  }, [access.campaignId]);
  // Leaving the view of the page stops the upload, which takes its files back
  useEffect(() => () => upload.current?.abort(), []);

  const problemText = (err: unknown): string => {
    if (!(err instanceof MapUploadError)) return t.problems.failed;
    if (err.problem === 'stopped') return t.stopped;
    const texts = { type: t.problems.type, 'too-large': t.problems.tooLarge, unreadable: t.problems.unreadable, full: t.problems.full, refused: t.problems.failed, failed: t.problems.failed };
    return err.message || texts[err.problem];
  };
  const choose = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    setProblem(null);
    try {
      const { width, height } = await checkMapFile(file);
      setChosen({ file, size: storedSize({ width, height }) });
    } catch (err) {
      setChosen(null);
      setProblem(problemText(err));
    }
  };

  const bytes = chosen && estimatedBytes(chosen.size);
  const left = storage && Math.max(0, storage.limit - storage.used);
  const busy = progress !== null;
  const start = async () => {
    setTried(true);
    if (!chosen || !details.title.trim()) return;
    const stop = new AbortController();
    upload.current = stop;
    setProblem(null);
    setProgress('preparing');
    try {
      const title = details.title.trim();
      const { handle, placed } = await createMap({ campaignId: access.campaignId, title, folder: details.folder.trim(), placeId: details.placeId, picture: chosen.file }, access.keys, access.identity, {
        signal: stop.signal,
        onProgress: ({ stored, files }) => setProgress({ stored, files }),
      });
      showToast(formatMessage(placed ? t.added : t.placeLost, { title }), placed ? 'success' : 'warning');
      await onAdded(handle.id);
    } catch (err) {
      console.error('[maps] Uploading a map failed:', err instanceof Error ? err.name : 'unknown');
      setProblem(problemText(err));
      setProgress(null);
    }
  };

  return (
    <Dialog
      open
      size="lg"
      title={t.addTitle}
      unsaved={chosen !== null}
      description={t.addText}
      closeLabel={t.cancel}
      // While uploading only the stop button ends it
      onClose={() => !busy && onClose()}
      footer={
        busy ? (
          <Button variant="secondary" onClick={() => upload.current?.abort()}>
            {t.stop}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              {t.cancel}
            </Button>
            <Button variant="primary" icon="upload" onClick={() => void start()}>
              {t.upload}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-5">
        {!busy && ways}
        <div className="space-y-2">
          <span className="block text-sm font-medium text-fg">{t.picture}</span>
          <p className="text-2xs text-fg-muted">{formatMessage(t.formats, { megabytes: Math.round(MAP_SOURCE_LIMITS.bytes / 1024 / 1024), edge: MAP_EDGE_MAX.toLocaleString(lang) })}</p>
          <div className="flex flex-wrap items-center gap-3">
            <input ref={input} type="file" accept={MAP_PICTURE_TYPES.join(',')} className="hidden" tabIndex={-1} aria-hidden="true" onChange={(event) => void choose(event.target.files?.[0])} />
            <Button variant="secondary" size="sm" icon="image" disabled={busy} onClick={() => input.current?.click()}>
              {chosen ? t.chooseOther : t.choose}
            </Button>
            {chosen && <span className="min-w-0 truncate text-sm text-fg">{chosen.file.name}</span>}
          </div>
          {chosen && bytes !== null && (
            <p className="text-2xs text-fg-muted">
              {formatMessage(t.size, { width: chosen.size.width.toLocaleString(lang), height: chosen.size.height.toLocaleString(lang), bytes: formatBytes(bytes, lang) })}
            </p>
          )}
          {storage && left !== null && <p className="text-2xs text-fg-muted">{formatMessage(t.room, { left: formatBytes(left, lang), limit: formatBytes(storage.limit, lang) })}</p>}
          {bytes !== null && left !== null && bytes > left && <Alert tone="warning">{t.tooFull}</Alert>}
          {tried && !chosen && !problem && <Alert tone="danger">{t.pictureRequired}</Alert>}
        </div>
        <MapFields lang={lang} access={access} value={details} onChange={setDetails} titleError={tried && !details.title.trim() ? t.titleRequired : null} items={items} graph={graph} reloadGraph={reloadGraph} disabled={busy} />
        {busy && (
          <div className="space-y-1" role="status">
            <ProgressBar
              label={t.progressLabel}
              value={progress === 'preparing' ? 0 : progress.stored}
              max={progress === 'preparing' ? 1 : progress.files}
              caption={progress === 'preparing' ? t.preparing : formatMessage(t.progress, { stored: progress.stored, files: progress.files })}
            />
            <p className="text-2xs text-fg-muted">{t.stay}</p>
          </div>
        )}
        {problem && <Alert tone="danger">{problem}</Alert>}
      </div>
    </Dialog>
  );
}
