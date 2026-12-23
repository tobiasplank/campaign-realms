/**
 * "What's new" dialog (phase 7, plan 20261219_plan_ui_feedback_round.md),
 * mounted once per page for signed-in users by BaseDocument. On the
 * dashboard it opens by itself when notes wait for the account; everywhere
 * the profile menu opens it with the newest notes. Closing it, also with
 * "Skip", stores the waiting notes as seen in the account.
 */
import { useCallback, useEffect, useState } from 'react';
import Artwork from '../base/Artwork';
import { artFor } from '../../lib/art';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import FullPicture from './FullPicture';
import { getTranslations, type Locale } from '../../i18n';
import { fetchWire } from '../../lib/api/client';
import { looseObject } from '../../lib/api/wire';
import { WHATS_NEW_OPEN_EVENT, WHATS_NEW_SEEN_EVENT, releaseDialogWire } from '../../lib/releases/wire';
import { formatMessage } from '../../lib/ui/format';
import { ServerMessageError, shownMessage } from '../../lib/ui/serverMessage';
import { showToast } from '../../lib/ui/toast';

type DialogData = Awaited<ReturnType<typeof load>>;

const toError = (_status: number, message: string | undefined) => (message ? new ServerMessageError(message) : new Error('releases'));

const load = (view: 'unseen' | 'recent') => fetchWire(`/api/user/releases?view=${view}`, undefined, releaseDialogWire, toError, { requireSuccess: true });

const markSeen = (ids: string[]) =>
  fetchWire('/api/user/releases', { method: 'POST', body: JSON.stringify({ ids }) }, looseObject({}), toError, { requireSuccess: true });

interface Props {
  lang: Locale;
  /** Open by itself when notes wait (the dashboard) */
  autoOpen: boolean;
  /** Notes wait for the account (server count, before the role filter) */
  pending: boolean;
}

export default function WhatsNew({ lang, autoOpen, pending }: Props) {
  const t = getTranslations(lang).whatsNew;
  const [data, setData] = useState<DialogData | null>(null);
  const [index, setIndex] = useState(0);

  const storeSeen = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      try {
        await markSeen(ids);
        window.dispatchEvent(new CustomEvent(WHATS_NEW_SEEN_EVENT));
      } catch (err) {
        console.error('[releases] Storing seen notes failed:', err);
        showToast(shownMessage(err, t.saveFailed), 'danger');
      }
    },
    [t],
  );

  const open = useCallback(
    async (view: 'unseen' | 'recent') => {
      try {
        const next = await load(view);
        if (view === 'unseen' && next.slides.length === 0) {
          // Only notes for other roles waited: nothing to show, they count as seen
          await storeSeen(next.unseen);
          return;
        }
        setIndex(0);
        setData(next);
      } catch (err) {
        console.error('[releases] Loading notes failed:', err);
        if (view === 'recent') showToast(shownMessage(err, t.loadFailed), 'danger');
      }
    },
    [storeSeen, t],
  );

  useEffect(() => {
    if (autoOpen && pending) void open('unseen');
  }, [autoOpen, pending, open]);

  useEffect(() => {
    const onOpen = () => void open('recent');
    window.addEventListener(WHATS_NEW_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(WHATS_NEW_OPEN_EVENT, onOpen);
  }, [open]);

  const close = () => {
    const unseen = data?.unseen ?? [];
    setData(null);
    void storeSeen(unseen);
  };

  if (!data) return null;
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
