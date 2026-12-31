/**
 * "Needs you" on the page after signing in (redesign, plan
 * 20261230_plan_redesign_foundation.md, stage 3): a sheet of parchment with
 * what waits for the member in all their campaigns, and their drafts. The
 * server counts without decrypting (`loadOpenItems`); names of characters
 * arrive once the character list has opened them. A request for the crown
 * opens by itself until it was closed once in this browser session.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { later } from '../base/Later';
import Parchment from '../base/Parchment';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/crowns';
import '../../i18n/parts/dashboards';
import { formatDeadline, rememberClosed, wasClosed, type OwnerCrownRequest } from '../../lib/campaign/crowns';
import { knownWaiting } from '../../lib/campaign/attention';
import { campaignPath } from '../../lib/campaign/invites';
import type { OpenItem, UnjudgedSheets } from '../../lib/campaign/openItems';
import { ownNames, watchOwnNames } from '../../lib/characters/ownNames';
import { characterEditPath, characterPath } from '../../lib/characters/paths';
import { dayTime } from '../../lib/ui/dayTime';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/start.css';

const CrownAnswerDialog = later(async () => ({ default: (await import('../campaign/crowns/CrownAnswer')).CrownAnswerDialog }));

/** What shows at once; the rest behind "Show more" */
const SHOWN = 5;

interface NeedsYouProps {
  lang: Locale;
  userId: string;
  items: OpenItem[];
  /** Sheets this browser judges, because the server can't */
  unjudged: UnjudgedSheets[];
  crowns: OwnerCrownRequest[];
  drafts: { id: string; publicId: string; updatedAt: string }[];
  campaigns: { id: string; publicId: string; title: string }[];
}

interface Row {
  key: string;
  text: string;
  detail: string;
  /** When it began to wait; takes turns with `detail` */
  at?: string;
  label: string;
  href?: string;
  onOpen?: () => void;
}

const NO_NAMES: ReadonlyMap<string, string> = new Map();

export default function NeedsYou({ lang, userId, items, unjudged, crowns, drafts, campaigns }: NeedsYouProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.dashboard.needs;
  const names = useSyncExternalStore(watchOwnNames, ownNames, () => NO_NAMES);
  const [waiting, setWaiting] = useState(crowns);
  const [answering, setAnswering] = useState<OwnerCrownRequest | null>(null);
  const [judged, setJudged] = useState<OpenItem[]>([]);
  const [all, setAll] = useState(false);
  // Days depend on the reader's time zone, which the server doesn't know
  const [here, setHere] = useState(false);
  useEffect(() => {
    setHere(true);
    setAnswering(crowns.find((request) => !wasClosed(request)) ?? null);
  }, [crowns]);

  // As the overview of the campaign counts them; what this tab found out before needs no rules
  useEffect(() => {
    let active = true;
    const add = (found: readonly OpenItem[]) => active && found.length > 0 && setJudged((list) => [...list, ...found]);
    setJudged([]);
    const open = unjudged.filter(({ campaignId, rules, sheets }) => {
      const count = knownWaiting(campaignId, rules, sheets);
      if (count) add([{ kind: 'approval', campaignId, count }]);
      return count === null;
    });
    void (async () => {
      if (open.length === 0) return;
      const { judgeSheets } = await import('../../lib/campaign/judgedSheets');
      // One campaign after the other: each loads its keys and its content
      for (const entry of open) {
        if (!active) return;
        const found = await judgeSheets(userId, entry).catch((err: unknown) => {
          console.warn('[dashboard] Checking which sheets wait failed:', err instanceof Error ? err.name : 'unknown');
          return [];
        });
        // Locked keys: none of the others opens either
        if (!found) return;
        add(found);
      }
    })().catch((err) => console.warn('[dashboard] Loading the check of sheets failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
  }, [unjudged, userId]);

  /** The next request nobody has closed yet, once this one is dealt with */
  const goOn = (left: readonly OwnerCrownRequest[], after: OwnerCrownRequest) => setAnswering(left.find((request) => request.campaignId !== after.campaignId && !wasClosed(request)) ?? null);

  const rows: Row[] = [
    ...waiting.map((request) => ({
      key: `crown:${request.campaignId}`,
      text: formatMessage(t.crown, { name: request.requesterName || dictionary.crowns.unnamed, campaign: request.title }),
      detail: formatMessage(t.crownUntil, { date: formatDeadline(request.dueAt, lang) }),
      label: t.answer,
      onOpen: () => setAnswering(request),
    })),
    ...[...items, ...judged].flatMap((item): Row[] => {
      const campaign = campaigns.find((entry) => entry.id === item.campaignId);
      if (!campaign) return [];
      if (item.kind === 'proposal') {
        return [{ key: `proposal:${item.characterId}`, text: formatMessage(t.proposal, { character: names.get(item.characterId) ?? t.yourCharacter }), detail: campaign.title, at: item.at, label: t.open, href: characterPath(item.publicId) }];
      }
      const text = { approval: t.approval, party: t.party, item: t.item, answer: t.answered }[item.kind];
      return [{ key: `${item.kind}:${item.campaignId}`, text: item.count === 1 ? text.one : formatMessage(text.many, { count: item.count }), detail: campaign.title, at: item.at, label: item.kind === 'answer' ? t.open : t.review, href: campaignPath(campaign.publicId) }];
    }),
    ...drafts.map((draft) => {
      const name = names.get(draft.id);
      return {
        key: `draft:${draft.id}`,
        text: name ? formatMessage(t.draft, { character: name }) : t.unnamedDraft,
        detail: here ? formatMessage(t.edited, { time: dayTime(lang, draft.updatedAt) }) : '\u00a0',
        label: dictionary.dashboard.finish,
        href: characterEditPath(draft.publicId),
      };
    }),
  ];
  // A button for a single row more would take the place of that row
  const shown = all || rows.length <= SHOWN + 1 ? rows : rows.slice(0, SHOWN);

  return (
    <>
      {rows.length > 0 && (
        <Parchment seal>
          <h2 id="needs-you" className="realm-start-needs__title">
            {t.heading}
          </h2>
          <ul className="realm-start-needs" aria-labelledby="needs-you">
            {shown.map((row) => (
              <li key={row.key}>
                <span className="min-w-0 flex-1">
                  <span id={`${row.key}-text`}>{row.text}</span>
                  <span className="realm-start-needs__detail">
                    <span>{row.detail}</span>
                    {row.at !== undefined && here && <time dateTime={row.at}>{dayTime(lang, row.at)}</time>}
                  </span>
                </span>
                {row.href !== undefined ? (
                  <a href={row.href} className="realm-btn realm-btn--sm" aria-describedby={`${row.key}-text`}>
                    {row.label}
                  </a>
                ) : (
                  <button type="button" className="realm-btn realm-btn--sm" aria-haspopup="dialog" aria-describedby={`${row.key}-text`} onClick={row.onOpen}>
                    {row.label}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {shown.length < rows.length && (
            <button type="button" className="realm-btn realm-btn--sm" onClick={() => setAll(true)}>
              {formatMessage(t.more, { count: rows.length - shown.length })}
            </button>
          )}
        </Parchment>
      )}
      {answering && (
        <CrownAnswerDialog
          key={answering.campaignId}
          request={answering}
          lang={lang}
          onKept={() => {
            const left = waiting.filter((request) => request.campaignId !== answering.campaignId);
            setWaiting(left);
            goOn(left, answering);
          }}
          onClose={() => {
            rememberClosed(answering);
            goOn(waiting, answering);
          }}
        />
      )}
    </>
  );
}
