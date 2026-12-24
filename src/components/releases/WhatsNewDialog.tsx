/** The slides of "What's new" (`WhatsNew.tsx`), loaded once there is something to show, with its styles. */
import { useState } from 'react';
import Artwork from '../base/Artwork';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import FullPicture from './FullPicture';
import type { DialogData } from './WhatsNew';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/versions';
import { artFor } from '../../lib/art';
import { formatMessage } from '../../lib/ui/format';
import { loadStyles } from '../../lib/ui/lateStyles';
import releaseStyles from '../../styles/releases.late.css?url';

// By address, so that not every page carries them
await loadStyles(releaseStyles);

export default function WhatsNewDialog({ lang, data, onClose: close }: { lang: Locale; data: DialogData; onClose: () => void }) {
  const t = getTranslations(lang).whatsNew;
  const [index, setIndex] = useState(0);
  const slides = data.slides;
  const slide = slides[index];
  /** Drawings of empty states keep their whole picture; scenes, banners and screenshots fill the box */
  const contain = !!slide?.art && artFor(slide.art)?.kind === 'empty';
  const last = index >= slides.length - 1;

  return (
    <Dialog
      open
      size="lg"
      frame
      title={t.title}
      closeLabel={t.close}
      onClose={close}
      footer={
        slides.length > 0 && (
          <>
            {!last && (
              <Button variant="ghost" onClick={close} className="mr-auto">
                {t.skip}
              </Button>
            )}
            {index > 0 && <Button onClick={() => setIndex(index - 1)}>{t.back}</Button>}
            {last ? (
              <Button variant="primary" onClick={close}>
                {t.done}
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setIndex(index + 1)}>
                {t.next}
              </Button>
            )}
          </>
        )
      }
    >
      {slide ? (
        <div className="space-y-4">
          {slide.image ? (
            <FullPicture slide={slide} labels={getTranslations(lang).versions.view} />
          ) : (
            slide.art &&
            artFor(slide.art) && (
              // The dialog carries the frame
              <div className="realm-whats-new__media" data-fit={contain ? 'contain' : undefined}>
                {/* Drawings of empty states run out through their brush edge and keep their own colours */}
                <Artwork id={slide.art} tint={!contain} brush={contain} eager sizes="(min-width: 48rem) 44rem, 100vw" />
              </div>
            )
          )}
          <div aria-live="polite" className="space-y-2">
            <h3 className="font-serif text-xl font-bold text-heading">{slide.title}</h3>
            {slide.body && <p className="text-sm text-fg-secondary whitespace-pre-line">{slide.body}</p>}
            {slide.points.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-sm text-fg-secondary">
                {slide.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            )}
          </div>
          {slides.length > 1 && (
            <div className="flex flex-wrap justify-center gap-1">
              {slides.map((item, i) => (
                <button
                  key={`${item.noteId}-${i}`}
                  type="button"
                  className="realm-whats-new__dot"
                  aria-label={formatMessage(t.slideLabel, { n: i + 1, total: slides.length })}
                  aria-current={i === index ? 'step' : undefined}
                  onClick={() => setIndex(i)}
                />
              ))}
            </div>
          )}
          {last && (
            <p className="text-sm">
              <a href="/versions" className="realm-details-link">
                {t.allVersions}
              </a>
            </p>
          )}
          {last && data.more.length > 0 && (
            <div className="border-t border-line-subtle pt-3">
              <h4 className="text-xs font-semibold text-fg-muted">{t.more}</h4>
              <ul className="mt-1 list-disc pl-5 text-sm text-fg-secondary">
                {data.more.map((title) => (
                  <li key={title}>{title}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-fg-muted">{t.empty}</p>
      )}
    </Dialog>
  );
}
