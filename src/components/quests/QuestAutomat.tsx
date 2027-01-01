/**
 * Applies quest acceptances (phase Q2): the quest becomes active with the
 * acceptor as contractor; acceptances that don't fit the quest (a party for
 * a single quest) are withdrawn. Mounted on every campaign page of DM roles
 * while the quests module is on.
 * Renders nothing; once the vault is unlocked in this tab it checks
 * acceptances on start, on every change signal and every ten minutes (`useDmAutomat`).
 */
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/quests';
import { processAcceptances } from '../../lib/quests/runs';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { useDmAutomat } from '../campaign/workspace/useDmAutomat';

interface QuestAutomatProps {
  lang: Locale;
  userId: string;
  campaignId: string;
}

const LIVE_TABLES = ['campaign_quest_acceptances'] as const;

export default function QuestAutomat({ lang, userId, campaignId }: QuestAutomatProps) {
  const t = getTranslations(lang).quests.automat;
  useDmAutomat(userId, campaignId, LIVE_TABLES, (keys, identity) =>
    processAcceptances(campaignId, keys, identity)
      .then((changed) => {
        if (changed > 0) showToast(formatMessage(t.applied, { count: changed }));
      })
      .catch((err: unknown) => console.error('[quests] Applying acceptances failed:', err)),
  );
  return null;
}
