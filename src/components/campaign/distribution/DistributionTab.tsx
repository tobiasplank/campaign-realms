/**
 * The tab "Distribution" of the player management for DM roles: the text
 * items of the campaign (plan 20261221_plan_next_stage/06_text_items.md,
 * phase 4) above the log of everything given and taken, and on top the
 * requests of players (phase 6) while some are open.
 */
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import type { Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/players';
import type { Identity } from '../../../lib/crypto/identity';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { ContentSource } from '../../../lib/rules/srd521/content';
import type { PartyData } from '../workspace/usePartyData';
import { openItemRequests } from '../../../lib/campaign/itemRequests';
import { later } from '../../base/Later';
import DistributionHistory from './DistributionHistory';
import TextItemBoard from './TextItemBoard';
import { useDistributionLedger } from './useDistributionLedger';

// Loaded with the first request
const RequestBoard = later(() => import('./RequestBoard'), { spinner: true });

interface DistributionTabProps {
  campaignId: string;
  campaignPublicId: string;
  identity: Identity;
  records: CampaignCharacterRecord[];
  members: CampaignPlayer[];
  parties: PartyData;
  sources: ContentSource[];
  dictionary: TranslationDictionary;
  lang: Locale;
}

export default function DistributionTab({ campaignId, campaignPublicId, identity, records, members, parties, sources, dictionary, lang }: DistributionTabProps) {
  const { ledger, failed, reload } = useDistributionLedger(campaignId, identity, records, sources, dictionary, lang);
  const t = dictionary.distributionHistory;
  if (failed && !ledger) return <Alert tone="warning">{t.failed}</Alert>;
  if (!ledger) {
    return (
      <p className="flex items-center gap-2 text-xs text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }
  const requests = openItemRequests(ledger.entries);
  const shared = { campaignId, ledger, reload, parties, dictionary, lang };
  return (
    <div className="space-y-8">
      {requests.length > 0 && <RequestBoard {...shared} identity={identity} requests={requests} />}
      <TextItemBoard {...shared} campaignPublicId={campaignPublicId} identity={identity} />
      <DistributionHistory {...shared} identity={identity} members={members} />
    </div>
  );
}
