/**
 * Chat of the session cockpit (phase P5a): chat messages and the campaign's
 * dice stream in one list, filtered by tabs. "Encounter only" appears with
 * the encounters module and lists the events of the running encounter
 * (phase P5d); they also appear in "All messages". Members write in
 * "All messages" and "Chat only". Everything is decrypted in the browser.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import SegmentedControl from '../../base/SegmentedControl';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/rollStream';
import { CHAT_TEXT_MAX, sendChatMessage, type ChatEntry } from '../../../lib/campaign/chat';
import type { StreamRoll } from '../../../lib/campaign/rollStream';
import type { EventLine } from '../../../lib/encounters/describe';
import { showToast } from '../../../lib/ui/toast';
import OrnamentRule from '../../base/OrnamentRule';
import { dayBreaks } from '../../../lib/ui/dayDividers';
import RollEntry from '../streams/RollEntry';
import EncounterLineItem from '../streams/EncounterLineItem';
import OlderLines, { useLatest } from '../streams/OlderLines';
import { streamView } from '../../../lib/campaign/streamState';
import TableFace from '../streams/TableFace';
import { useCampaignStreams } from './useCampaignStreams';
import { useTablePeople } from './useTablePeople';
import { OPEN_COCKPIT_EVENT, cockpitTabOf, type CockpitTab } from '../../../lib/ui/cockpit';
import '../../../styles/campaign.css';

const AskRolls = later(() => import('./AskRolls'));

interface CockpitChatProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Encounters module on: shows the "Encounter only" tab */
  encounters: boolean;
  /** DM roles ask for rolls here, where the answers come in */
  asks: boolean;
}

/** Pixels from the end that still count as reading the newest message */
const END_MARGIN = 48;

const sizeOf = (element: HTMLElement) => `${element.clientHeight}/${element.scrollHeight}`;

type StreamItem =
  | { kind: 'chat'; at: string; id: string; chat: ChatEntry }
  | { kind: 'roll'; at: string; id: string; roll: StreamRoll }
  | { kind: 'encounter'; at: string; id: string; line: EventLine };

export default function CockpitChat({ lang, userId, campaignId, encounters, asks }: CockpitChatProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.cockpitChat;
  const { identity, chat, rolls, rollMessages, encounter, encounterCombatants, reload } = useCampaignStreams(campaignId, userId, encounters, dictionary);
  const [tab, setTab] = useState<CockpitTab>('all');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const { limit, more, restart } = useLatest();
  /** The lines were in view once: a folded column loads no pictures */
  const [seen, setSeen] = useState(false);
  const people = useTablePeople(campaignId, identity, seen);
  /** Whether the newest message is in view; reading older ones isn't interrupted by new ones */
  const [atEnd, setAtEnd] = useState(true);
  const followsEnd = useRef(true);
  const follow = useCallback((end: boolean) => {
    followsEnd.current = end;
    setAtEnd(end);
  }, []);
  /** Size of the list the observer saw last: a scroll event ahead of it comes from the window or the lines, not from the reader */
  const measured = useRef('');
  /** Height of the list before older lines were added above, to stay at the same line */
  const heightBefore = useRef<number | null>(null);
  /** Lines and tab drawn last */
  const drawn = useRef({ total: 0, tab });

  // "See all" on the dashboard opens the cockpit with its filter
  useEffect(() => {
    const open = (event: Event) => {
      const wanted = cockpitTabOf(event);
      if (wanted && (wanted !== 'encounter' || encounters)) {
        setTab(wanted);
        follow(true);
        restart();
      }
    };
    window.addEventListener(OPEN_COCKPIT_EVENT, open);
    return () => window.removeEventListener(OPEN_COCKPIT_EVENT, open);
  }, [encounters, restart, follow]);

  // Oldest first, like a chat
  const items = useMemo(() => {
    const merged: StreamItem[] = [
      ...(chat.list ?? []).map((entry) => ({ kind: 'chat' as const, at: entry.createdAt, id: entry.id, chat: entry })),
      ...(rolls.list ?? []).map((roll) => ({ kind: 'roll' as const, at: roll.createdAt, id: roll.id, roll })),
      ...(encounter.list ?? []).map((line) => ({ kind: 'encounter' as const, at: line.createdAt, id: `e${String(line.seq).padStart(6, '0')}`, line })),
    ];
    return merged.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  }, [chat.list, rolls.list, encounter.list]);
  const matching = useMemo(() => items.filter((item) => tab === 'all' || item.kind === tab), [items, tab]);
  const total = matching.length;
  // The list is drawn once everything answered; what is missing is named above it, never instead of it
  const streams = [
    { tab: 'chat', view: streamView(chat), failed: t.loadFailed },
    { tab: 'roll', view: streamView(rolls), failed: dictionary.rollStream.loadFailed },
    { tab: 'encounter', view: streamView(encounter), failed: t.encounterFailed },
  ].filter((stream) => tab === 'all' || stream.tab === tab);
  const loading = streams.some((stream) => stream.view === 'loading');
  const missing = streams.filter((stream) => stream.view === 'failed');
  const loaded = identity !== null && !loading && missing.length < streams.length;
  const shown = matching.slice(-limit);
  const days = dayBreaks(shown, (item) => item.at, lang);

  // New messages and tab changes keep the newest message in view, older lines the one being read
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const before = drawn.current;
    drawn.current = { total, tab };
    if (heightBefore.current !== null) {
      element.scrollTop += element.scrollHeight - heightBefore.current;
      heightBefore.current = null;
    } else if (followsEnd.current || before.tab !== tab || before.total === 0) {
      element.scrollTop = element.scrollHeight;
    } else if (total > before.total) {
      // The lines being read stay drawn
      more(total - before.total);
    }
  }, [total, tab, limit, more]);

  // The newest message stays in view when the panel opens after its lines were drawn (collapsed, phones), another part takes room beside the list, or lines grow
  useEffect(() => {
    const element = list.current;
    if (!loaded || !element) return;
    const observer = new ResizeObserver(() => {
      measured.current = sizeOf(element);
      if (element.clientHeight > 0) setSeen(true);
      if (followsEnd.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [loaded]);

  const showOlder = () => {
    if (!list.current?.clientHeight) return;
    heightBefore.current = list.current.scrollHeight;
    more();
  };
  const chooseTab = (next: CockpitTab) => {
    setTab(next);
    follow(true);
    restart();
  };

  const tabs: { value: CockpitTab; label: string }[] = [
    { value: 'all', label: t.tabs.all },
    { value: 'chat', label: t.tabs.chat },
    { value: 'roll', label: t.tabs.rolls },
    ...(encounters ? [{ value: 'encounter' as const, label: t.tabs.encounter }] : []),
  ];
  const canWrite = tab === 'all' || tab === 'chat';
  const time = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });

  const send = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!identity || sending || !draft.trim()) return;
    setSending(true);
    try {
      await sendChatMessage(campaignId, identity, draft);
      setDraft('');
      follow(true);
      reload();
    } catch (err) {
      console.error('[cockpit] Sending failed:', err);
      showToast(t.sendFailed, 'danger');
    } finally {
      setSending(false);
    }
  };

  const empty = tab === 'encounter' ? t.emptyEncounter : tab === 'roll' ? t.emptyRolls : tab === 'chat' ? t.emptyChat : t.emptyAll;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {asks && identity && rollMessages !== null && <AskRolls dictionary={dictionary} lang={lang} campaignId={campaignId} userId={userId} identity={identity} rolls={rollMessages} />}
      <SegmentedControl options={tabs} value={tab} onChange={chooseTab} label={t.tabsLabel} className="realm-segmented--fill" />

      {identity && !loading && missing.map((stream) => (
        <p key={stream.tab} className="text-danger">
          {stream.failed}
        </p>
      ))}
      <div className="min-h-0 flex-1 overflow-hidden">
        {!identity && <p className="text-fg-secondary">{t.locked}</p>}
        {identity && loading && <Icon name="loader" className="animate-spin text-accent" />}
        {loaded && (
          <div
            ref={list}
            className="realm-lines"
            role="group"
            aria-label={t.streamLabel}
            // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- the stream scrolls on its own, so keyboard users must be able to focus it (WCAG 2.1.1)
            tabIndex={0}
            onScroll={(event) => {
              const element = event.currentTarget;
              if (measured.current === sizeOf(element)) follow(element.scrollHeight - element.scrollTop - element.clientHeight < END_MARGIN);
            }}
          >
            {/* Older lines added while reading back are no news */}
            <ol aria-live={atEnd ? 'polite' : 'off'}>
              {total > shown.length && <OlderLines key={tab} label={t.older} onMore={showOlder} />}
              {shown.length === 0 && missing.length === 0 && <li className="text-fg-secondary">{empty}</li>}
              {shown.map((item, index) => [
                days[index] && (
                  <li key={`day-${item.id}`}>
                    <OrnamentRule label={days[index]} />
                  </li>
                ),
                item.kind === 'encounter' ? (
                  <li key={item.id}>
                    <EncounterLineItem line={item.line} combatants={encounterCombatants} time={time} roundLabel={t.encounter.roundDivider} faces={people.faces} />
                  </li>
                ) : item.kind === 'chat' ? (
                  <li key={item.id} className="realm-line">
                    <TableFace people={people} senderId={item.chat.senderId} className="realm-line__face" />
                    <div className="realm-line__text">
                      <p>
                        <strong>{item.chat.senderName || t.someone}</strong> <time dateTime={item.at}>{time.format(new Date(item.at))}</time>
                      </p>
                      <p className="whitespace-pre-wrap">{item.chat.text}</p>
                    </div>
                  </li>
                ) : (
                  <li key={item.id}>
                    <RollEntry roll={item.roll} dictionary={dictionary} time={time} someone={t.someone} people={people} />
                  </li>
                ),
              ])}
            </ol>
          </div>
        )}
      </div>

      {canWrite && identity && (
        <form className="realm-send" onSubmit={(event) => void send(event)}>
          <input type="text" value={draft} maxLength={CHAT_TEXT_MAX} onChange={(event) => setDraft(event.target.value)} placeholder={t.placeholder} aria-label={t.placeholder} className="realm-input" />
          <button type="submit" disabled={sending || !draft.trim()} title={t.send} aria-label={t.send} className="realm-btn realm-btn--icon">
            <Icon name="send" />
          </button>
        </form>
      )}
    </div>
  );
}
