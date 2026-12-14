/**
 * Chat of the session cockpit (phase P5a): chat messages and the campaign's
 * dice stream in one list, filtered by tabs. "Encounter only" appears with
 * the encounters module and lists the events of the running encounter
 * (phase P5d); they also appear in "All messages". Members write in
 * "All messages" and "Chat only". Everything is decrypted in the browser.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Icon from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import { getTranslations, type Locale } from '../../../i18n';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { CHAT_TEXT_MAX, loadChat, sendChatMessage, type ChatEntry } from '../../../lib/campaign/chat';
import { loadRolls, rollTotal, type StreamRoll } from '../../../lib/campaign/rollStream';
import { describeEncounter, type EventLine } from '../../../lib/encounters/describe';
import { loadRunningEncounter, type LoadedEncounter } from '../../../lib/encounters/client';
import { onIdentityUnlocked } from '../../../lib/realtime/events';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { localDice } from '../../play/useRoller';
import { occasionText } from '../workspace/CampaignRollStream';

interface CockpitChatProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Encounters module on: shows the "Encounter only" tab */
  encounters: boolean;
}

type ChatTab = 'all' | 'chat' | 'roll' | 'encounter';

type StreamItem =
  | { kind: 'chat'; at: string; id: string; chat: ChatEntry }
  | { kind: 'roll'; at: string; id: string; roll: StreamRoll }
  | { kind: 'encounter'; at: string; id: string; line: EventLine };

const LIVE_TABLES = ['campaign_messages', 'campaign_keys'] as const;
const LIVE_TABLES_ENCOUNTERS = ['campaign_messages', 'campaign_keys', 'campaign_encounters', 'campaign_encounter_events'] as const;

export default function CockpitChat({ lang, userId, campaignId, encounters }: CockpitChatProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.cockpitChat;
  const rollT = dictionary.rollStream;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [chat, setChat] = useState<ChatEntry[] | null>(null);
  const [rolls, setRolls] = useState<StreamRoll[] | null>(null);
  const [encounter, setEncounter] = useState<LoadedEncounter | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<ChatTab>('all');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [run, setRun] = useState(0);
  const list = useRef<HTMLOListElement>(null);

  const checkIdentity = useCallback(() => {
    void loadIdentityState(userId).then((state) => {
      if (state.state === 'unlocked') setIdentity(state.identity);
    });
  }, [userId]);
  useEffect(() => {
    checkIdentity();
    return onIdentityUnlocked(checkIdentity);
  }, [checkIdentity]);

  useRealtime(campaignId, encounters ? LIVE_TABLES_ENCOUNTERS : LIVE_TABLES, () => setRun((count) => count + 1), { enabled: identity !== null, throttleMs: 300 });

  useEffect(() => {
    if (!identity) return;
    let active = true;
    // A failing encounter request must not hide the chat
    const running = encounters
      ? loadRunningEncounter(campaignId, identity).catch((err: unknown) => {
          console.error('[cockpit] Loading the encounter failed:', err);
          return null;
        })
      : Promise.resolve(null);
    Promise.all([loadChat(campaignId, identity), loadRolls(campaignId, identity), running])
      .then(([loadedChat, loadedRolls, loadedEncounter]) => {
        if (!active) return;
        setChat(loadedChat);
        setRolls(loadedRolls);
        setEncounter(loadedEncounter);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[cockpit] Loading the chat failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, run, encounters]);

  const encounterLines = useMemo(
    () => (encounter?.encounter ? describeEncounter(encounter.events, encounter.authority, t.encounter, dictionary.encounters.run.health, dictionary.encounters.attack.outcomes, dictionary.contentWizard.vocabulary.conditions, dictionary.rules.abilities) : []),
    [encounter, t.encounter, dictionary.encounters.run.health, dictionary.encounters.attack.outcomes, dictionary.contentWizard.vocabulary.conditions],
  );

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

  const tabs: { value: ChatTab; label: string }[] = [
    { value: 'all', label: t.tabs.all },
    { value: 'chat', label: t.tabs.chat },
    { value: 'roll', label: t.tabs.rolls },
    ...(encounters ? [{ value: 'encounter' as const, label: t.tabs.encounter }] : []),
  ];
  const canWrite = tab === 'all' || tab === 'chat';
  const time = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!identity || sending || !draft.trim()) return;
    setSending(true);
    try {
      await sendChatMessage(campaignId, identity, draft);
      setDraft('');
      setRun((count) => count + 1);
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
                  <p className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="text-fg-muted">
                      {occasionText(item.roll, rollT)} · {localDice(item.roll.formula, dictionary.characters.rolls)}
                      {item.roll.groups.length > 1 && ` × ${item.roll.groups.length}`}
                    </span>
                    <span className="shrink-0 font-semibold text-gold">
                      {item.roll.groups.length > 1 ? item.roll.groups.map((group) => group.join(' ')).join(' | ') : rollTotal(item.roll)}
                    </span>
                  </p>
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
            className="min-w-0 flex-1 rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-fg-secondary outline-none transition-colors focus:border-line-accent"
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
