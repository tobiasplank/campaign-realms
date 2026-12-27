/**
 * Above every campaign page: says that content is missing because the member
 * lacks a key (src/lib/campaign/missingKeys.ts). The views of the page find
 * that out. Whenever a key is handed on or replaced, the page looks again;
 * once a new one is there, the notice goes and every view loads again in
 * place, so nothing typed is lost.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { later } from '../../base/Later';
import type { Locale } from '../../../i18n';
import { resyncCampaign } from '../../../lib/realtime/client';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { keysAsked, missingKeys, onKeysArrived, onMissingKeys, setPageCampaign } from '../../../lib/campaign/missingKeys';

const KeyNoticeText = later(() => import('./KeyNoticeText'));
const KEY_TABLES = ['campaign_keys'] as const;
/** DM roles hand the keys on when someone joins and change them when someone leaves, without opening another page */
const DM_TABLES = [...KEY_TABLES, 'campaign_members'] as const;

export default function KeyNotice({ lang, userId, campaignId, isDm }: { lang: Locale; userId: string; campaignId: string; isDm: boolean }) {
  useEffect(() => setPageCampaign(campaignId), [campaignId]);
  useEffect(() => onKeysArrived(resyncCampaign), []);
  const lookAgain = useCallback(async () => {
    try {
      await (await import('../../../lib/campaign/lookAgain')).lookForKeys(userId, campaignId);
    } catch (err) {
      console.error('[campaign-keys] Looking for the keys again failed:', err);
    }
  }, [userId, campaignId]);
  // Only pages that work with the keys ask again
  useRealtime(campaignId, isDm ? DM_TABLES : KEY_TABLES, () => {
    if (keysAsked(campaignId)) void lookAgain();
  });
  const missing = useSyncExternalStore(onMissingKeys, () => missingKeys(), () => null);
  // It may have come before this listened
  const lacks = missing !== null;
  useEffect(() => {
    if (lacks) void lookAgain();
  }, [lacks, lookAgain]);
  return missing && <KeyNoticeText lang={lang} userId={userId} campaignId={campaignId} isDm={isDm} missing={missing} />;
}
