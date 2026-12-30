/**
 * "Show a picture" (plan 07b, section 3): a file, the line players read below
 * it and a note they never see; then on the table at once or into the queue.
 * With `previous` only its words change.
 */
import { useEffect, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import TextField from '../base/TextField';
import Toggle from '../base/Toggle';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/presentation';
import { PICTURE_LIMITS } from '../../lib/presentation/piece';
import { STAGE_LIMITS } from '../../lib/presentation/stage';
import { enqueuePicture, keepPicture, keptFrom, showPicture, type KeptPicture, type Opened, type OpenPicture, type PictureWords } from '../../lib/presentation/store';
import { formatMessage } from '../../lib/ui/format';
import { showFailure, showToast } from '../../lib/ui/toast';
import { WikiImageError } from '../../lib/wiki/images';
import ParchmentPicture from './ParchmentPicture';
import styles from '../../styles/table.late.css?url';

export { styles };

interface Props {
  lang: Locale;
  context: Opened;
  previous?: OpenPicture;
  onClose: () => void;
  onSaved?: () => void | Promise<void>;
}

interface Chosen {
  file: File;
  url: string;
}

export default function PictureForm({ lang, context, previous, onClose, onSaved }: Props) {
  const dictionary = getTranslations(lang);
  const t = dictionary.presentation;
  const input = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [name, setName] = useState(previous?.payload.name ?? '');
  const [once, setOnce] = useState(previous?.payload.once ?? false);
  const [line, setLine] = useState(previous?.payload.line ?? '');
  const [note, setNote] = useState(previous?.payload.note ?? '');
  const [busy, setBusy] = useState<'show' | 'add' | 'save' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** What earlier tries stored: the next one goes on from there */
  const kept = useRef<KeptPicture | null>(previous ? keptFrom(previous) : null);
  const [over, setOver] = useState(false);
  useEffect(() => (chosen ? () => URL.revokeObjectURL(chosen.url) : undefined), [chosen]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      // Whatever the browser can draw is a picture, whatever its name says
      (await createImageBitmap(file)).close();
      setChosen({ file, url: URL.createObjectURL(file) });
      setProblem(null);
    } catch {
      setProblem(t.dialog.notAPicture);
    }
  };
  const words = (): PictureWords => ({ ...(name.trim() ? { name: name.trim() } : {}), ...(line.trim() ? { line: line.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}), ...(once ? { once } : {}) });

  const store = async (then: 'show' | 'add' | 'save') => {
    setBusy(then);
    setProblem(null);
    try {
      if (previous) {
        await keepPicture(context, null, words(), kept);
        showToast(t.saved);
      } else if (chosen) {
        const { id, payload } = await keepPicture(context, chosen.file, words(), kept);
        if (then === 'show') await showPicture(context, id, payload);
        else if (!(await enqueuePicture(context, id))) {
          setProblem(formatMessage(t.dialog.keptQueueFull, { count: STAGE_LIMITS.queue }));
          setBusy(null);
          return;
        }
        showToast(then === 'show' ? t.shownToast : t.queuedToast);
      }
      await onSaved?.();
      onClose();
    } catch (err) {
      console.error('[presentation] Storing a picture failed:', err instanceof Error ? err.name : 'unknown');
      if (err instanceof WikiImageError && err.status === 413) setProblem(t.dialog.tooLarge);
      else if (chosen && kept.current?.file === chosen.file && kept.current.picture) setProblem(then === 'show' ? t.dialog.keptNotShown : t.dialog.keptNotQueued);
      else showFailure(err, t.failed);
      setBusy(null);
    }
  };

  return (
    <Dialog
      open
      title={previous ? t.dialog.editTitle : t.dialog.title}
      description={previous ? undefined : t.dialog.hint}
      icon="image"
      closeLabel={dictionary.ui.close}
      // A picture on its way is finished first
      onClose={() => !busy && onClose()}
      footer={
        previous ? (
          <Button variant="primary" busy={busy === 'save'} onClick={() => void store('save')}>
            {t.dialog.save}
          </Button>
        ) : (
          <>
            <Button variant="secondary" icon="plus" busy={busy === 'add'} disabled={!chosen || busy !== null} onClick={() => void store('add')}>
              {t.dialog.add}
            </Button>
            <Button variant="primary" icon="eye" busy={busy === 'show'} disabled={!chosen || busy !== null} onClick={() => void store('show')}>
              {t.dialog.showNow}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4">
        {problem && <Alert tone="danger">{problem}</Alert>}
        {previous ? (
          <div className="realm-table-gallery__picture">
            <ParchmentPicture image={previous.payload.preview} fit="fill" rim={6} />
          </div>
        ) : (
          <>
            <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => void choose(event.target.files?.[0])} />
            <button
              type="button"
              className="realm-table-drop"
              data-over={over || undefined}
              onClick={() => input.current?.click()}
              onDragOver={(event) => {
                event.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(event) => {
                event.preventDefault();
                setOver(false);
                void choose(event.dataTransfer.files[0]);
              }}
            >
              {chosen ? (
                <img src={chosen.url} alt={t.dialog.preview} />
              ) : (
                <>
                  <Icon name="image" size="2rem" className="text-accent" />
                  <span className="font-semibold">{t.dialog.choose}</span>
                  <span className="text-2xs text-fg-muted">{t.dialog.drop}</span>
                </>
              )}
            </button>
            {chosen && (
              <Button variant="ghost" size="sm" onClick={() => input.current?.click()}>
                {t.dialog.change}
              </Button>
            )}
          </>
        )}
        <TextField label={t.dialog.name} value={name} onChange={setName} maxLength={PICTURE_LIMITS.name} hint={t.dialog.nameHint} />
        <TextField label={t.dialog.line} value={line} onChange={setLine} maxLength={PICTURE_LIMITS.line} placeholder={t.dialog.linePlaceholder} hint={t.dialog.lineHint} />
        <TextField label={t.dialog.note} value={note} onChange={setNote} rows={3} maxLength={PICTURE_LIMITS.note} hint={t.dialog.noteHint} />
        <Toggle checked={once} onChange={setOnce} label={t.dialog.once} description={t.dialog.onceHint} />
      </div>
    </Dialog>
  );
}
