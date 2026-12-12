/**
 * Applies quest acceptances (phase Q2): the quest becomes active with the
 * acceptor as contractor; acceptances that don't fit the quest (a party for
 * a single quest) are withdrawn. Mounted on every campaign page of DM roles
 * while the quests module is on.
 * Renders nothing; once the vault is unlocked in this tab it checks
 * acceptances on start, on every change signal and every minute.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getTranslations, type Locale } from '../../i18n';
import { loadIdentityState, type Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { processAcceptances } from '../../lib/quests';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

interface QuestAutomatProps {
  lang: Locale;
  userId: string;
  campaignId: string;
}

const LIVE_TABLES = ['campaign_quest_acceptances'] as const;
const INTERVAL_MS = 60_000;

export default function QuestAutomat({ lang, userId, campaignId }: QuestAutomatProps) {
  const t = getTranslations(lang).quests.automat;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [run, setRun] = useState(0);
  const running = useRef(false);
  const again = useRef(false);

  // Only a vault already unlocked in this tab; the automat never asks for it
  useEffect(() => {
    if (identity) return;
    let active = true;
    const check = () =>
      loadIdentityState(userId)
        .then((state) => active && state.state === 'unlocked' && setIdentity(state.identity))
        .catch(() => undefined);
    void check();
    const timer = window.setInterval(check, INTERVAL_MS / 2);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [identity, userId]);

  const trigger = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, LIVE_TABLES, trigger, { enabled: identity !== null, throttleMs: 1500 });
  useEffect(() => {
    if (!identity) return;
    const timer = window.setInterval(trigger, INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [identity, trigger]);

  useEffect(() => {
    if (!identity) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    ensureCampaignKeys(campaignId, identity)
      .then((keys) => processAcceptances(campaignId, keys, identity))
      .then((changed) => {
        if (changed > 0) showToast(formatMessage(t.applied, { count: changed }));
      })
      .catch((err) => console.error('[quests] Applying acceptances failed:', err))
      .finally(() => {
        running.current = false;
        if (again.current) {
          again.current = false;
          trigger();
        }
      });
  }, [campaignId, identity, run, t, trigger]);

  return null;
}
