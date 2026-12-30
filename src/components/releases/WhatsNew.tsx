/**
 * "What's new" dialog (phase 7, plan 20261219_plan_ui_feedback_round.md),
 * mounted once per page for signed-in users by BaseDocument. On the
 * dashboard it opens by itself when notes wait for the account; everywhere
 * the profile menu opens it with the newest notes. Closing it, also with
 * "Skip", stores the waiting notes as seen in the account.
 */
import { useCallback, useEffect, useState } from 'react';
import { later } from '../base/Later';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import { fetchWire } from '../../lib/api/client';
import { looseObject } from '../../lib/api/wire';
import { WHATS_NEW_OPEN_EVENT, WHATS_NEW_SEEN_EVENT } from '../../lib/releases/wire';
import { ServerMessageError } from '../../lib/ui/serverMessage';
import { showFailure } from '../../lib/ui/toast';

const WhatsNewDialog = later(() => import('./WhatsNewDialog'), {
  // Closing it stores the notes as seen, which nobody has read; the next opening tries again (`opened`)
  failed: () => undefined,
});

export type DialogData = Awaited<ReturnType<typeof load>>;

const toError = (status: number, message: string | undefined) => (message ? new ServerMessageError(message, status) : new Error('releases'));

const load = async (view: 'unseen' | 'recent') => {
  const { releaseDialogWire } = await import('../../lib/releases/dialogWire');
  return fetchWire(`/api/user/releases?view=${view}`, undefined, releaseDialogWire, toError, { requireSuccess: true });
};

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
  /** Counts the openings: a dialog that failed to load is tried again with the next one */
  const [opened, setOpened] = useState(0);

  const storeSeen = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      try {
        await markSeen(ids);
        window.dispatchEvent(new CustomEvent(WHATS_NEW_SEEN_EVENT));
      } catch (err) {
        console.error('[releases] Storing seen notes failed:', err);
        showFailure(err, t.saveFailed);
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
        setData(next);
        setOpened((count) => count + 1);
      } catch (err) {
        console.error('[releases] Loading notes failed:', err);
        if (view === 'recent') showFailure(err, t.loadFailed);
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

  return data ? <WhatsNewDialog key={opened} lang={lang} data={data} onClose={close} /> : null;
}
