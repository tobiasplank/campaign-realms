/**
 * The slides of "What's new" (`WhatsNew.tsx`), loaded once there is something
 * to show, with its styles. The last slide lists the notes that didn't fit;
 * each opens in the same dialog.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import EmptyArt from '../base/EmptyArt';
import Icon from '../base/Icon';
import FullPicture from './FullPicture';
import { NoteScene } from './NotePicture';
import NoteRow from './NoteRow';
import NoteView, { NotePoints } from './NoteView';
import type { DialogData } from './WhatsNew';
import { getTranslations, translate, type Locale, type Translator } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/versions';
import { areaKey, placeLabel } from '../../lib/releases/areas';
import type { DialogSlide } from '../../lib/releases/notes';
import { formatMessage } from '../../lib/ui/format';
import releaseStyles from '../../styles/releases.late.css?url';

/** By address, so that not every page carries them; `later` loads them before the dialog shows */
export const styles = releaseStyles;

export default function WhatsNewDialog({ lang, data: { slides, more }, onClose: close }: { lang: Locale; data: DialogData; onClose: () => void }) {
  const t = getTranslations(lang).whatsNew;
  const view = getTranslations(lang).versions.view;
  const [index, setIndex] = useState(0);
  /** A note of the list, opened */
  const [opened, setOpened] = useState<DialogSlide | null>(null);
  const text: Translator = (path, params) => translate(lang, path, params);

  const allVersions = (
    <a href="/versions" className="realm-btn realm-btn--ghost">
      <Icon name="history" />
      {t.allVersions}
    </a>
  );

  if (slides.length === 0) {
    return (
      <Dialog open size="sm" title={t.title} closeLabel={t.close} onClose={close}>
        <EmptyArt size="stage" titleAs="h3" title={t.empty} more={allVersions}>
          {null}
        </EmptyArt>
      </Dialog>
    );
  }

  if (opened) {
    return (
      <Dialog
        scene={<NoteScene />}
        open
        size="lg"
        title={opened.title}
        description={placeLabel(opened.area, opened.version, text)}
        closeLabel={t.close}
        onClose={close}
        footer={
          <Button variant="ghost" className="mr-auto" icon="arrow-left" onClick={() => setOpened(null)}>
            {t.back}
          </Button>
        }
      >
        <NoteView slide={opened} labels={view} />
      </Dialog>
    );
  }

  const slide: DialogSlide | undefined = slides[index];
  const steps = slides.length + (more.length > 0 ? 1 : 0);
  const last = index === steps - 1;
  return (
    <Dialog
      scene={<NoteScene />}
      open
      size="lg"
      title={slide ? slide.title : t.more}
      description={t.title}
      closeLabel={t.close}
      onClose={close}
      footer={
        <div className="realm-whats-new__foot">
          {index > 0 && (
            <Button variant="ghost" className="realm-whats-new__back" onClick={() => setIndex(index - 1)}>
              {t.back}
            </Button>
          )}
          {steps > 1 && (
            <div className="realm-whats-new__dots">
              {Array.from({ length: steps }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  className="realm-whats-new__dot"
                  aria-label={formatMessage(t.slideLabel, { n: i + 1, total: steps })}
                  aria-current={i === index ? 'step' : undefined}
                  onClick={() => setIndex(i)}
                />
              ))}
            </div>
          )}
          <Button variant="primary" className="realm-whats-new__next" onClick={last ? close : () => setIndex(index + 1)}>
            {last ? t.done : t.next}
          </Button>
        </div>
      }
    >
      <div className="realm-whats-new" aria-live="polite">
        {slide ? (
          <div key={index} className="realm-whats-new__slide space-y-4">
            <FullPicture slide={slide} labels={view} />
            {slide.body && <p className="whitespace-pre-line text-sm text-fg">{slide.body}</p>}
            <NotePoints points={slide.points} />
          </div>
        ) : (
          <ul className="realm-surface realm-list-rule px-4">
            {more.map((note, i) => (
              <li key={i}>
                <NoteRow slide={note} area={text(areaKey(note.area))} onOpen={() => setOpened(note)} />
              </li>
            ))}
          </ul>
        )}
        {last && <p className="mt-2 text-center">{allVersions}</p>}
      </div>
    </Dialog>
  );
}
