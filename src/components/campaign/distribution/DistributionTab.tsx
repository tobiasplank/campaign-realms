/**
 * The page "Distribution" for DM roles (plan
 * 20261221_plan_next_stage/06_text_items.md, phases 4 and 6; redesign step
 * 19): what waits for a word, the text items and the log as a few rows, each
 * with a view of its own, and the way to hand something out.
 */
import { useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon, { type IconName } from '../../base/Icon';
import { later } from '../../base/Later';
import { LoadingNote } from '../../base/Placeholder';
import { useBackStep } from '../../base/useBackStep';
import type { Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/itemRequests';
import '../../../i18n/parts/players';
import '../../../styles/campaign.css';
import '../../../styles/party.css';
import type { Identity } from '../../../lib/crypto/identity';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { ContentSource } from '../../../lib/rules/srd521/content';
import type { PartyData } from '../workspace/usePartyData';
import ModuleNew from '../../base/ModuleNew';
import HeaderPart from '../workspace/HeaderPart';
import { openItemRequests } from '../../../lib/campaign/itemRequests';
import { dayTime } from '../../../lib/ui/dayTime';
import { formatMessage } from '../../../lib/ui/format';
import LogRow from './LogRow';
import { logGroups, waitingHandovers, useDistributionLedger } from './useDistributionLedger';

// Each view comes when it is opened
const RequestBoard = later(() => import('./RequestBoard'), { spinner: true });
const TextItemBoard = later(() => import('./TextItemBoard'), { spinner: true });
const HandoverBoard = later(() => import('./HandoverBoard'), { spinner: true });
const DistributionHistory = later(() => import('./DistributionHistory'), { spinner: true });

const PARTS = ['requests', 'texts', 'handovers', 'log'] as const;
type Part = (typeof PARTS)[number];
const ICONS: Record<Part, IconName> = { requests: 'message-square', texts: 'scroll-text', handovers: 'swap', log: 'history' };
/** What was handed out, shown below the rows */
const HANDED_OUT = new Set(['dm', 'leader', 'answer']);
const LATEST = 2;

interface DistributionTabProps {
  campaignId: string;
  campaignPublicId: string;
  /** The wizard */
  distributeHref: string;
  identity: Identity;
  records: CampaignCharacterRecord[];
  members: CampaignPlayer[];
  parties: PartyData;
  sources: ContentSource[];
  dictionary: TranslationDictionary;
  lang: Locale;
}

export default function DistributionTab({ campaignId, campaignPublicId, distributeHref, identity, records, members, parties, sources, dictionary, lang }: DistributionTabProps) {
  const { ledger, failed, reload } = useDistributionLedger(campaignId, identity, records, sources, dictionary, lang);
  const [part, setPart] = useState<Part | null>(() => PARTS.find((name) => name === new URLSearchParams(window.location.search).get('part')) ?? null);
  // The address only says where to begin; going back leads to the rows
  useEffect(() => {
    const address = new URL(window.location.href);
    if (!address.searchParams.has('part')) return;
    address.searchParams.delete('part');
    window.history.replaceState(window.history.state, '', address);
  }, []);
  useBackStep(part !== null, () => {
    setPart(null);
    return false;
  });
  useEffect(() => {
    if (part) document.getElementById('distribution-part')?.focus();
  }, [part]);

  const t = dictionary.distributionHistory;
  const o = dictionary.distribution.overview;
  if (!ledger) {
    return failed ? (
      <Alert tone="warning" action={<Button size="sm" onClick={reload}>{dictionary.srdEntry.retry}</Button>}>
        {t.failed}
      </Alert>
    ) : (
      <LoadingNote>{t.loading}</LoadingNote>
    );
  }
  const requests = openItemRequests(ledger.entries);
  const { repairs, closed, transfers } = waitingHandovers(ledger);
  const groups = logGroups(ledger.entries);
  const shared = { campaignId, ledger, reload, parties, dictionary, lang };
  const waits = (count: number) => (count === 0 ? o.nothing : count === 1 ? o.oneWaits : formatMessage(o.waiting, { count: count.toLocaleString(lang) }));
  const texts = ledger.board?.open.length;
  const lines: Record<Part, string> = {
    requests: waits(requests.length),
    texts: texts === undefined ? dictionary.textBoard.failed : texts === 0 ? o.noTexts : formatMessage(o.texts, { count: texts.toLocaleString(lang) }),
    handovers: waits(repairs.length + closed.length + transfers.length),
    log: groups.length === 0 ? t.empty : formatMessage(o.latest, { when: dayTime(lang, groups[0].at) }),
  };

  if (part) {
    return (
      <section aria-labelledby="distribution-part" className="max-w-4xl space-y-5" data-own-head>
        <header className="realm-on-picture space-y-1">
          <Button variant="ghost" size="sm" icon="arrow-left" className="-ml-2" onClick={() => setPart(null)}>
            {dictionary.distribution.heading}
          </Button>
          <h1 id="distribution-part" tabIndex={-1} className="realm-module-header__title outline-none">
            {o.parts[part]}
          </h1>
          <p>{part === 'texts' ? o.textsHint : part === 'log' ? t.intro : lines[part]}</p>
        </header>
        {part === 'requests' && <RequestBoard {...shared} identity={identity} requests={requests} />}
        {part === 'texts' && <TextItemBoard {...shared} campaignPublicId={campaignPublicId} identity={identity} />}
        {part === 'handovers' && <HandoverBoard {...shared} identity={identity} members={members} />}
        {part === 'log' && <DistributionHistory {...shared} campaignId={campaignId} groups={groups} members={members} />}
      </section>
    );
  }

  const latest = groups.filter(({ entries }) => entries.every(({ entry, change }) => entry.status === 'applied' && HANDED_OUT.has(change.kind ?? 'dm'))).slice(0, LATEST);
  const handOut = (
    <a className="realm-btn realm-btn--primary realm-btn--md w-full" href={distributeHref}>
      {o.start}
    </a>
  );
  return (
    <div className="space-y-6">
      <div className="realm-module-top max-lg:hidden!">
        <div>{handOut}</div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <HeaderPart place="line">{dictionary.distribution.openHint}</HeaderPart>
        <ul className="realm-surface realm-list-rule">
          {PARTS.map((name) => (
            <li key={name}>
              <button type="button" className="realm-waiting realm-waiting--link w-full text-left" onClick={() => setPart(name)}>
                <Icon name={ICONS[name]} className="shrink-0 text-xl text-fg-secondary" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{o.parts[name]}</span>
                  <span className="block text-xs text-fg-secondary">{lines[name]}</span>
                </span>
                <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
              </button>
            </li>
          ))}
        </ul>
        {latest.length > 0 && (
          <section aria-labelledby="distribution-latest">
            <h2 id="distribution-latest" className="realm-section-title">
              {o.latestHeading}
            </h2>
            <ul className="realm-surface realm-list-rule">
              {latest.map((group) => (
                <LogRow key={group.id} group={group} ledger={ledger} parties={parties} members={members} dictionary={dictionary} lang={lang} plain />
              ))}
            </ul>
          </section>
        )}
      </div>
      <ModuleNew>{handOut}</ModuleNew>
    </div>
  );
}
