/**
 * The words of a picture (plan 07b, section 3): its name, the line players
 * read below it and a note they never see. New pictures are uploaded in the
 * albums.
 */
import { useRef, useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import TextField from '../base/TextField';
import Toggle from '../base/Toggle';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/presentation';
import { PICTURE_LIMITS } from '../../lib/presentation/piece';
import { keepPicture, keptFrom, showPicture, type KeptPicture, type Opened, type OpenPicture, type PictureWords } from '../../lib/presentation/store';
import { showFailure, showToast } from '../../lib/ui/toast';
import ParchmentPicture from './ParchmentPicture';
import '../../styles/table.css';

interface Props {
  lang: Locale;
  context: Opened;
  previous: OpenPicture;
  onClose: () => void;
  onSaved?: () => void | Promise<void>;
  /** What else can be done with a picture of the collection */
  own?: { shown: boolean; queued: boolean; onEnqueue: () => void; onUnqueue: () => void; onMove?: () => void; onRemove: () => void };
}

export default function PictureForm({ lang, context, previous, onClose, onSaved, own }: Props) {
  const dictionary = getTranslations(lang);
  const t = dictionary.presentation;
  const [name, setName] = useState(previous.payload.name ?? '');
  const [once, setOnce] = useState(previous.payload.once ?? false);
  const [line, setLine] = useState(previous.payload.line ?? '');
  const [note, setNote] = useState(previous.payload.note ?? '');
  const [busy, setBusy] = useState<'show' | 'save' | null>(null);
  /** What earlier tries stored: the next one goes on from there */
  const kept = useRef<KeptPicture | null>(keptFrom(previous));
  const words = (): PictureWords => ({ ...(name.trim() ? { name: name.trim() } : {}), ...(line.trim() ? { line: line.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}), ...(once ? { once } : {}) });

  const changed = (['name', 'line', 'note', 'once'] as const).some((key) => words()[key] !== previous.payload[key]);

  const store = async (then: 'show' | 'save') => {
    setBusy(then);
    try {
      const { id, payload } = changed ? await keepPicture(context, null, words(), kept) : previous;
      if (then === 'show') await showPicture(context, id, payload);
      showToast(then === 'show' ? t.shownToast : t.saved);
      await onSaved?.();
      onClose();
    } catch (err) {
      console.error('[presentation] Storing a picture failed:', err instanceof Error ? err.name : 'unknown');
      showFailure(err, t.failed);
      setBusy(null);
    }
  };

  return (
    <Dialog
      open
      title={t.dialog.editTitle}
      closeLabel={dictionary.ui.close}
      // A change on its way is finished first
      onClose={() => !busy && onClose()}
      footer={
        <>
          {own && (
            <Button variant="danger" className="mr-auto" disabled={busy !== null} onClick={own.onRemove}>
              {t.remove}
            </Button>
          )}
          <Button variant={own && !own.shown ? 'ghost' : 'primary'} busy={busy === 'save'} disabled={!changed || busy !== null} onClick={() => void store('save')}>
            {t.dialog.save}
          </Button>
          {own && !own.shown && (
            <Button variant="primary" busy={busy === 'show'} disabled={busy !== null} onClick={() => void store('show')}>
              {t.dialog.showNow}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="realm-table-gallery__picture">
          <ParchmentPicture image={previous.payload.preview} fit="fill" rim={6} />
        </div>
        <TextField label={t.dialog.name} value={name} onChange={setName} maxLength={PICTURE_LIMITS.name} hint={t.dialog.nameHint} />
        <TextField label={t.dialog.line} value={line} onChange={setLine} maxLength={PICTURE_LIMITS.line} placeholder={t.dialog.linePlaceholder} hint={t.dialog.lineHint} />
        <TextField label={t.dialog.note} value={note} onChange={setNote} rows={3} maxLength={PICTURE_LIMITS.note} hint={t.dialog.noteHint} />
        <Toggle checked={once} onChange={setOnce} label={t.dialog.once} description={t.dialog.onceHint} />
        {own && (
          <div className="flex flex-wrap justify-center gap-x-4">
            <Button variant="ghost" icon={own.queued ? 'close' : 'plus'} onClick={own.queued ? own.onUnqueue : own.onEnqueue}>
              {own.queued ? t.unqueue : t.enqueue}
            </Button>
            {own.onMove && (
              <Button variant="ghost" icon="folder" onClick={own.onMove}>
                {t.gallery.moveShort}
              </Button>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
