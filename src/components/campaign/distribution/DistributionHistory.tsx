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

interface DistributionHistoryProps {
  ledger: DistributionLedger;
  groups: readonly LogGroup[];
  members: CampaignPlayer[];
  parties: PartyData;
  dictionary: TranslationDictionary;
  lang: Locale;
}

const PAGE = 15;

export default function DistributionHistory({ ledger, groups, members, parties, dictionary, lang }: DistributionHistoryProps) {
  const t = dictionary.distributionHistory;
  const [shown, setShown] = useState(PAGE);
  return (
    <div className="space-y-4">
      {ledger.unreadable > 0 && <Alert tone="info">{formatMessage(t.unreadable, { count: ledger.unreadable, holders: ledger.unreadableHolders.map(holderNames(ledger, parties, dictionary)).join(', ') })}</Alert>}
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
