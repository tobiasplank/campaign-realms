/**
 * Distribution log for DM roles (phase P2c; redesign step 19): every
 * distribution, exchange and party storage transfer of the campaign, opened
 * with the DM key, the latest first.
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/players';
import type { Locale } from '../../../i18n';
import type { CampaignPlayer } from '../../../lib/characters/server';
import { formatMessage } from '../../../lib/ui/format';
import type { PartyData } from '../workspace/usePartyData';
import LogRow from './LogRow';
import { holderNames, type DistributionLedger, type LogGroup } from './useDistributionLedger';
import FormerEntries from '../former/FormerEntries';
import { entryHolder, unconfirmedOf } from '../../../lib/campaign/inventoryStore';

interface DistributionHistoryProps {
  campaignId: string;
  ledger: DistributionLedger;
  groups: readonly LogGroup[];
  members: CampaignPlayer[];
  parties: PartyData;
  dictionary: TranslationDictionary;
  lang: Locale;
}

const PAGE = 15;

export default function DistributionHistory({ campaignId, ledger, groups, members, parties, dictionary, lang }: DistributionHistoryProps) {
  const t = dictionary.distributionHistory;
  const [shown, setShown] = useState(PAGE);
  const nameOf = holderNames(ledger, parties, dictionary);
  const former = unconfirmedOf(ledger.unread);
  const closed = ledger.unread.filter((item) => item.state !== 'unconfirmed');
  const closedNames = [...new Set(closed.map((item) => nameOf(entryHolder(item.entry))))];
  return (
    <div className="space-y-4">
      <FormerEntries campaignId={campaignId} entries={former} holderOf={(opened) => nameOf(entryHolder(opened.entry))} labelOf={ledger.labelOf} book={ledger.book} isDm dictionary={dictionary} lang={lang} />
      {closed.length > 0 && <Alert tone="info">{formatMessage(t.unreadable, { count: closed.length, holders: closedNames.join(', ') })}</Alert>}
      {groups.length === 0 ? (
        <p className="text-sm text-fg-secondary">{t.empty}</p>
      ) : (
        <ul className="realm-surface realm-list-rule">
          {groups.slice(0, shown).map((group) => (
            <LogRow key={group.id} group={group} ledger={ledger} parties={parties} members={members} dictionary={dictionary} lang={lang} />
          ))}
        </ul>
      )}
      {groups.length > shown && (
        <div className="text-center">
          <Button size="sm" variant="ghost" onClick={() => setShown((value) => value + PAGE)}>
            {t.showMore}
          </Button>
        </div>
      )}
    </div>
  );
}
