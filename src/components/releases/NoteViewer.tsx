/**
 * The large view of the versions page (plan 04, section 11: FB-2): a click on
 * a card or row opens the note; the buttons and the arrow keys go through every
 * note on the page, across versions. The cards are rendered on the server and
 * only carry `data-note-open`.
 */
import { useEffect, useRef, useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import NoteView from './NoteView';
import { getTranslations, translate, type Locale } from '../../i18n';
import '../../i18n/parts/versions';
import { areaKey } from '../../lib/releases/areas';
import type { NoteStep } from '../../lib/releases/versionsPage';
import { NOTE_OPEN_ATTRIBUTE } from '../../lib/releases/wire';
import { formatMessage } from '../../lib/ui/format';
import { versionLabel } from '../../lib/versions/display';
import '../../styles/releases.css';

interface Props {
  lang: Locale;
  steps: NoteStep[];
}

export default function NoteViewer({ lang, steps }: Props) {
  const t = getTranslations(lang).versions.view;
  const [index, setIndex] = useState<number | null>(null);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const id = event.target instanceof Element ? event.target.closest(`[${NOTE_OPEN_ATTRIBUTE}]`)?.getAttribute(NOTE_OPEN_ATTRIBUTE) : null;
      const at = id ? steps.findIndex((step) => step.noteId === id) : -1;
      if (at >= 0) setIndex(at);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [steps]);

  const open = index !== null;
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      // The picture in full size covers the view
      if (!step || event.altKey || event.ctrlKey || event.metaKey || document.querySelector('.realm-note-full[open]')) return;
      event.preventDefault();
      setIndex((at) => at !== null && steps[at + step] ? at + step : at);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, steps]);

  // Every note starts at its top
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    top.current?.parentElement?.scrollTo({ top: 0 });
  }, [index]);

  const step = index === null ? undefined : steps[index];
  const day = new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' });
  return (
    <Dialog
      open={step !== undefined}
      size="wide"
      frame
      title={step ? versionLabel(step.version, (path, params) => translate(lang, path, params)) : ''}
      description={step && day.format(new Date(step.date))}
      closeLabel={t.close}
      onClose={() => setIndex(null)}
      footer={
        index !== null && (
          <>
            <Button disabled={index === 0} icon="arrow-left" onClick={() => setIndex(index - 1)}>
              {t.back}
            </Button>
            <p className="flex-1 whitespace-nowrap text-center text-xs text-fg-muted" aria-live="polite">
              {formatMessage(t.position, { n: index + 1, total: steps.length })}
            </p>
            <Button disabled={index === steps.length - 1} onClick={() => setIndex(index + 1)}>
              {t.next}
              <Icon name="arrow-right" />
            </Button>
          </>
        )
      }
    >
      <div ref={top} />
      {step && <NoteView key={index} slide={step} area={translate(lang, areaKey(step.area))} labels={t} />}
    </Dialog>
  );
}
