/**
 * Ends the play session (plan 20261221_plan_next_stage/02_interface_polish.md,
 * 4.1). Opened by the "End session" buttons through the window event
 * "open-session-end". Without a running fight the session ends at once; with
 * one the dialog says that the fight is paused with the session, lists what
 * is still open and offers to end the fight instead.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import { OpenItems } from '../../encounters/PauseDialog';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaign';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { postSessionAction } from '../../../lib/campaign/sessionsClient';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { encounterErrorText, fetchRunningId, loadRunningEncounter, readsWhole } from '../../../lib/encounters/client';
import { endEncounter, finishEncounter } from '../../../lib/encounters/sending';
import { decidedResult, type EncounterState } from '../../../lib/encounters/state';
import { formatMessage } from '../../../lib/ui/format';
import { shownMessage } from '../../../lib/ui/serverMessage';
import { showFailure } from '../../../lib/ui/toast';
import { OPEN_SESSION_END_EVENT } from '../../../lib/ui/campaignEvents';

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** The encounters module is on */
  encounters: boolean;
}

/** The running fight; `opened` is null while the vault is locked in this tab */
interface RunningFight {
  id: string;
  opened: { state: EncounterState; whole: boolean; identity: Identity } | null;
}

async function findFight(campaignId: string, userId: string): Promise<RunningFight | null> {
  const id = await fetchRunningId(campaignId);
  if (!id) return null;
  try {
    const vault = await loadIdentityState(userId);
    if (vault.state !== 'unlocked') return { id, opened: null };
    const loaded = await loadRunningEncounter(campaignId, vault.identity);
    // The result it proposes goes by the hit points everyone sees
    const { shownState } = await import('../../../lib/encounters/shownHitPoints');
    return loaded.encounter ? { id: loaded.encounter.id, opened: { state: shownState(loaded), whole: readsWhole(loaded), identity: vault.identity } } : null;
  } catch (err) {
    console.error('[sessions] Opening the running fight failed:', err);
    return { id, opened: null };
  }
}

export default function SessionEndDialog({ lang, userId, campaignId, encounters }: Props) {
  const dictionary = getTranslations(lang);
  const t = dictionary.campaignSessions;
  const [fight, setFight] = useState<RunningFight | null>(null);
  const [busy, setBusy] = useState<'pause' | 'end' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const working = useRef(false);

  const endSession = useCallback(async () => {
    await postSessionAction(campaignId, { action: 'end' });
    window.location.reload();
  }, [campaignId]);

  useEffect(() => {
    const open = async () => {
      if (working.current) return;
      working.current = true;
      try {
        const running = encounters ? await findFight(campaignId, userId) : null;
        setError(null);
        if (running) setFight(running);
        else await endSession();
      } catch (err) {
        console.error('[sessions] Ending the session failed:', err);
        showFailure(err, t.networkError);
      } finally {
        working.current = false;
      }
    };
    const listener = () => void open();
    window.addEventListener(OPEN_SESSION_END_EVENT, listener);
    return () => window.removeEventListener(OPEN_SESSION_END_EVENT, listener);
  }, [campaignId, userId, encounters, endSession, t.networkError]);

  const pauseWithSession = async () => {
    setBusy('pause');
    setError(null);
    try {
      await endSession();
    } catch (err) {
      console.error('[sessions] Ending the session failed:', err);
      setError(shownMessage(err, t.networkError));
      setBusy(null);
    }
  };
  /** Ends the fight for good, then the session; the end screen offers the distribution */
  const endBoth = async () => {
    if (!fight) return;
    setBusy('end');
    setError(null);
    try {
      if (fight.opened) {
        const result = fight.opened.whole ? decidedResult(fight.opened.state) : null;
        const keys = await ensureCampaignKeys(campaignId, fight.opened.identity);
        await finishEncounter(campaignId, fight.id, keys, result ? { result } : {});
      } else await endEncounter(campaignId, fight.id);
      await endSession();
    } catch (err) {
      console.error('[sessions] Ending the fight and the session failed:', err);
      setError(encounterErrorText(err, shownMessage(err, t.networkError)));
      setBusy(null);
    }
  };
  const close = () => {
    if (busy === null) setFight(null);
  };
  const title = fight?.opened?.state.title;

  return (
    <Dialog
      open={fight !== null}
      icon="clock"
      title={t.endTitle}
      onClose={close}
      closeLabel={t.close}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={close} disabled={busy !== null}>
            {t.cancel}
          </Button>
          <Button variant="secondary" size="sm" icon="flag" busy={busy === 'end'} disabled={busy !== null} onClick={() => void endBoth()}>
            {t.endFightInstead}
          </Button>
          <Button variant="primary" size="sm" icon="circle-pause" busy={busy === 'pause'} disabled={busy !== null} onClick={() => void pauseWithSession()}>
            {t.endAndPause}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-fg-secondary">{title ? formatMessage(t.endFightText, { title }) : t.endFightUntitled}</p>
        {fight?.opened && <OpenItems state={fight.opened.state} dictionary={dictionary} />}
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  );
}
