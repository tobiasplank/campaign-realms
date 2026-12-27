/** Title, folder and place of a stored map, and deleting it (plan 09, building plan 4) */
import { useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import ConfirmButton from '../base/ConfirmButton';
import Dialog from '../base/Dialog';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { ContentRequestError, requestContentOutline } from '../../lib/campaignContent/client';
import { knownFrom, MapMarksError, saveMarks } from '../../lib/maps/marksStore';
import { deleteMap } from '../../lib/maps/store';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { WorldGraph } from '../../lib/world';
import MapFields, { type MapDetails } from './MapFields';
import type { MapItem, WholeMapItem } from './MapsApp';
import type { MapAccess } from './OpenMapPage';

interface EditMapDialogProps {
  lang: Locale;
  access: MapAccess;
  item: WholeMapItem;
  items: readonly MapItem[];
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  /** Deletes the drawing the map was made from; missing when it has none */
  onDeleteDrawing?: () => Promise<void>;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onDeleted: () => Promise<void>;
}

export default function EditMapDialog({ lang, access, item, items, graph, reloadGraph, onDeleteDrawing, onClose, onSaved, onDeleted }: EditMapDialogProps) {
  const { form: t, open } = getTranslations(lang).maps;
  const { campaignId, keys, identity } = access;
  const [details, setDetails] = useState<MapDetails>({ title: item.title, folder: item.folder, placeId: item.marks.placeId });
  const [drawingToo, setDrawingToo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const run = async (what: string, action: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await action();
    } catch (err) {
      console.error(`[maps] ${what} failed:`, err instanceof Error ? err.name : 'unknown');
      setProblem(err instanceof MapMarksError ? open.marksLocked : err instanceof ContentRequestError && err.status === 409 ? open.conflict : open.changeFailed);
      setBusy(false);
    }
  };
  const save = () =>
    run('Saving a map', async () => {
      const { title, folder, placeId } = details;
      await saveMarks(campaignId, item.open, { ...item.marks, placeId }, knownFrom(await requestContentOutline(campaignId)), keys, identity, { title: title.trim(), folder: folder.trim() });
      await onSaved();
      showToast(t.saved, 'success');
    });
  const remove = () =>
    run('Deleting a map', async () => {
      await deleteMap(campaignId, item.open);
      if (drawingToo) {
        await onDeleteDrawing?.().catch((err: unknown) => {
          console.error('[maps] Deleting the drawing of a map failed:', err instanceof Error ? err.name : 'unknown');
          showToast(t.drawingLeft, 'warning');
        });
      }
      await onDeleted();
      showToast(formatMessage(t.removed, { title: item.title }), 'success');
    });

  const noTitle = !details.title.trim();
  return (
    <Dialog
      open
      size="lg"
      title={t.editTitle}
      closeLabel={t.cancel}
      onClose={onClose}
      footer={
        <>
          <ConfirmButton variant="danger" size="md" icon="trash" confirmLabel={t.removeConfirm} disabled={busy} onConfirm={remove} className="mr-auto">
            {t.remove}
          </ConfirmButton>
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" busy={busy} disabled={noTitle} onClick={() => void save()}>
            {t.save}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <MapFields lang={lang} access={access} value={details} onChange={setDetails} titleError={noTitle ? t.titleRequired : null} items={items} graph={graph} reloadGraph={reloadGraph} disabled={busy} />
        {onDeleteDrawing && <Checkbox label={t.removeDrawing} description={t.removeDrawingHint} checked={drawingToo} onChange={setDrawingToo} disabled={busy} />}
        {problem && <Alert tone="danger">{problem}</Alert>}
      </div>
    </Dialog>
  );
}
