/**
 * Chat of the session cockpit (phase P5a): chat messages and the campaign's
 * dice stream in one list, filtered by tabs. "Encounter only" appears with
 * the encounters module and lists the events of the running encounter
 * (phase P5d); they also appear in "All messages". Members write in
 * "All messages" and "Chat only". Everything is decrypted in the browser.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import Icon from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import { getTranslations, type Locale } from '../../../i18n';
import { CHAT_TEXT_MAX, sendChatMessage, type ChatEntry } from '../../../lib/campaign/chat';
import type { StreamRoll } from '../../../lib/campaign/rollStream';
import type { EventLine } from '../../../lib/encounters/describe';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { rollLine } from '../streams/rollLine';
import { useCampaignStreams } from './useCampaignStreams';
import { OPEN_COCKPIT_EVENT, cockpitTabOf, type CockpitTab } from '../../../lib/ui/cockpit';

interface CockpitChatProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Encounters module on: shows the "Encounter only" tab */
  encounters: boolean;
}

type StreamItem =
  | { kind: 'chat'; at: string; id: string; chat: ChatEntry }
  | { kind: 'roll'; at: string; id: string; roll: StreamRoll }
  | { kind: 'encounter'; at: string; id: string; line: EventLine };

export default function CockpitChat({ lang, userId, campaignId, encounters }: CockpitChatProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.cockpitChat;
  const rollT = dictionary.rollStream;
  const { identity, chat, rolls, encounterLines, failed, reload } = useCampaignStreams(campaignId, userId, encounters, dictionary);
  const [tab, setTab] = useState<CockpitTab>('all');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLOListElement>(null);

  // "See all" on the dashboard opens the cockpit with its filter
  useEffect(() => {
    const open = (event: Event) => {
      const wanted = cockpitTabOf(event);
      if (wanted && (wanted !== 'encounter' || encounters)) setTab(wanted);
    };
    window.addEventListener(OPEN_COCKPIT_EVENT, open);
    return () => window.removeEventListener(OPEN_COCKPIT_EVENT, open);
  }, [encounters]);

  // Oldest first, like a chat
  const items = useMemo(() => {
    const merged: StreamItem[] = [
      ...(chat ?? []).map((entry) => ({ kind: 'chat' as const, at: entry.createdAt, id: entry.id, chat: entry })),
      ...(rolls ?? []).map((roll) => ({ kind: 'roll' as const, at: roll.createdAt, id: roll.id, roll })),
      ...encounterLines.map((line) => ({ kind: 'encounter' as const, at: line.createdAt, id: `e${String(line.seq).padStart(6, '0')}`, line })),
    ];
    return merged.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  }, [chat, rolls, encounterLines]);
  const shown = items.filter((item) => tab === 'all' || item.kind === tab);

  // New messages and tab changes keep the newest message in view
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [shown.length, tab]);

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
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <SegmentedControl options={tabs} value={tab} onChange={setTab} label={t.tabsLabel} className="realm-segmented--grid" />

      <div className="min-h-0 flex-1 overflow-hidden">
        {!identity && <p className="text-2xs text-fg-muted">{t.locked}</p>}
        {identity && failed && <p className="text-2xs text-danger">{t.loadFailed}</p>}
        {identity && !failed && chat === null && <Icon name="loader" className="animate-spin text-accent" />}
        {identity && chat !== null && (
          <ol ref={list} className="h-full space-y-2 overflow-y-auto pr-1" aria-live="polite" aria-label={t.streamLabel}>
            {shown.length === 0 && <li className="text-2xs text-fg-muted">{empty}</li>}
            {shown.map((item) =>
              item.kind === 'encounter' ? (
                <li key={item.id} className="flex items-baseline gap-1.5 rounded-lg border border-line-subtle bg-surface-sunken px-2.5 py-1.5 text-xs">
                  <Icon name="swords" className="shrink-0 self-center text-gold" />
                  <span className="min-w-0 flex-1 break-words text-fg-secondary">{item.line.text}</span>
                  <time className="shrink-0 text-2xs text-fg-faint" dateTime={item.at}>
                    {time.format(new Date(item.at))}
                  </time>
                </li>
              ) : item.kind === 'chat' ? (
                <li key={item.id} className={`rounded-lg border px-2.5 py-1.5 ${item.chat.senderId === userId ? 'border-line-accent bg-surface-hover' : 'border-line-subtle bg-surface'}`}>
                  <p className="flex items-baseline justify-between gap-2 text-2xs">
                    <span className="truncate font-semibold text-fg-secondary">{item.chat.senderName || t.someone}</span>
                    <time className="shrink-0 text-fg-faint" dateTime={item.at}>
                      {time.format(new Date(item.at))}
                    </time>
                  </p>
                  <p className="whitespace-pre-wrap break-words text-xs text-fg">{item.chat.text}</p>
                </li>
              ) : (
                <li key={item.id} className="rounded-lg border border-line-subtle bg-surface-sunken px-2.5 py-1.5">
                  <p className="flex items-baseline justify-between gap-2 text-2xs">
                    <span className="flex min-w-0 items-center gap-1 truncate font-semibold text-fg-secondary">
                      <Icon name="dices" className="shrink-0 text-accent" />
                      <span className="truncate">{formatMessage(rollT.byline, { player: item.roll.senderName || t.someone, character: item.roll.characterName || rollT.unnamedCharacter })}</span>
                    </span>
                    <time className="shrink-0 text-fg-faint" dateTime={item.at}>
                      {time.format(new Date(item.at))}
                    </time>
                  </p>
                  {(() => {
                    const line = rollLine(item.roll, dictionary);
                    return (
                      <p className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="text-fg-muted">{line.detail ? `${line.title} · ${line.detail}` : line.title}</span>
                        {line.result !== null && <span className="shrink-0 font-semibold text-gold">{line.result}</span>}
                      </p>
                    );
                  })()}
                </li>
              ),
            )}
          </ol>
        )}
      </div>

      {canWrite && identity && (
        <form className="flex items-center gap-1.5" onSubmit={(event) => void send(event)}>
          <input
            type="text"
            value={draft}
            maxLength={CHAT_TEXT_MAX}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t.placeholder}
            aria-label={t.placeholder}
            className="realm-input realm-input--compact min-w-0 flex-1"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="shrink-0 rounded-lg border border-line-accent bg-brand/20 px-3 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-brand/30 disabled:opacity-50"
          >
            {t.send}
          </button>
        </form>
      )}
    </div>
  );
}
