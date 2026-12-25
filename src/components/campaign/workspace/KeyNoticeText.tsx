/** The words of `KeyNotice`; while they stand there, a key that is handed on is picked up at once */
import { useCallback, useEffect } from 'react';
import Alert from '../../base/Alert';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import type { MissingKeys } from '../../../lib/campaign/missingKeys';
import { loadIdentityState } from '../../../lib/crypto/identity';
import { useRealtime } from '../../../lib/realtime/useRealtime';

const KEY_TABLES = ['campaign_keys'] as const;

interface KeyNoticeTextProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  missing: NonNullable<MissingKeys>;
}

export default function KeyNoticeText({ lang, userId, campaignId, missing }: KeyNoticeTextProps) {
  const lookAgain = useCallback(async () => {
    try {
      const state = await loadIdentityState(userId);
      // Reports what it finds to `missingKeys`, which ends this notice
      if (state.state === 'unlocked') await ensureCampaignKeys(campaignId, state.identity);
    } catch (err) {
      console.error('[campaign-keys] Looking for the missing key failed:', err);
    }
  }, [userId, campaignId]);
  useRealtime(campaignId, KEY_TABLES, () => void lookAgain());
  // It may have come before this listened
  useEffect(() => void lookAgain(), [lookAgain]);

  return (
    <div className="px-4 pt-4 sm:px-6">
      <Alert tone={missing === 'broken' ? 'warning' : 'info'}>{getTranslations(lang).campaignKeys.status[missing]}</Alert>
    </div>
  );
}
