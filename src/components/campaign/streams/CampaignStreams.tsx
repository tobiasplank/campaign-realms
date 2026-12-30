/**
 * Stream board of the campaign dashboard (plan
 * 20261215_plan_play_streams_and_casting.md, phase P5): chat, dice stream
 * and the running encounter side by side, every card the same height with
 * its own scrolling, newest first. "See all" opens the cockpit sidebar with
 * the matching filter, where members also write. Each card draws its latest
 * 50 entries and adds older ones on scrolling; while loading, the cards stand
 * there with placeholder lines.
 */
import type { ReactNode } from 'react';
import Icon, { type IconName } from '../../base/Icon';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaign';
import { formatMessage } from '../../../lib/ui/format';
import { streamView, type StreamState } from '../../../lib/campaign/streamState';
import { useCampaignStreams } from '../cockpit/useCampaignStreams';
import { openCockpit, type CockpitTab } from '../../../lib/ui/cockpit';
import RollEntry from './RollEntry';
import OrnamentRule from '../../base/OrnamentRule';
import { dayBreaks } from '../../../lib/ui/dayDividers';
import EncounterLineItem from './EncounterLineItem';
import OlderLines, { useLatest } from './OlderLines';
import { PlaceholderRows } from '../../base/Placeholder';
import '../../../styles/campaign.css';

interface CampaignStreamsProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Encounters module on: the encounter card */
  encounters: boolean;
}

function StreamCard({ title, drawing, icon, tab, seeAll, seeAllLabel, empty, loading, children }: { title: string; /** Version of the small frame's drawing, so neighbours differ */ drawing: 1 | 2 | 3; icon: IconName; tab: CockpitTab; seeAll: string; seeAllLabel: string; empty: string | null; /** Placeholder lines instead of the entries */ loading: boolean; children: ReactNode }) {
  const id = `stream-${tab}`;
  return (
    <section className="realm-stream-card realm-frame realm-frame--standard flex h-80 min-w-0 flex-col" data-drawing={drawing} aria-labelledby={id}>
      <header className="mx-(--realm-frame-inset) mt-(--realm-frame-inset) flex items-center justify-between gap-2 border-b border-line-subtle px-3 pt-2.5 pb-2">
        <h3 id={id} className="flex min-w-0 items-center gap-2 font-serif text-sm font-bold text-heading">
          <Icon name={icon} className="shrink-0 text-accent" />
          <span className="truncate">{title}</span>
        </h3>
        <button type="button" className="realm-details-link shrink-0" aria-label={seeAllLabel} onClick={() => openCockpit(tab)}>
          {seeAll}
        </button>
      </header>
      {/* The frame's inset keeps scrolling text and the focus ring clear of the drawing at the corners */}
      {/* eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- it scrolls on its own, so keyboard users must be able to focus it (WCAG 2.1.1) */}
      <div className="realm-stream-card__scroll mx-(--realm-frame-inset) mb-(--realm-frame-inset) min-h-0 flex-1 overflow-y-auto rounded-md px-3 py-2.5" tabIndex={0} role="region" aria-labelledby={id}>{loading ? <PlaceholderRows count={6} /> : empty ? <p className="text-2xs text-fg-muted">{empty}</p> : <ol className="space-y-2">{children}</ol>}</div>
    </section>
  );
}

export default function CampaignStreams({ lang, userId, campaignId, encounters }: CampaignStreamsProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.campaignStreams;
  const c = dictionary.cockpitChat;
  const { locked, chat: chatState, rolls: rollState, encounter, encounterCombatants } = useCampaignStreams(campaignId, userId, encounters, dictionary);
  const chat = chatState.list ?? [];
  const rolls = rollState.list ?? [];
  const encounterLines = encounter.list ?? [];
  const time = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });

  const chatLines = useLatest();
  const rollLines = useLatest();
  const fightLines = useLatest();

  // Newest first; a divider opens each day (plan F4)
  const chatNewest = chat.slice(-chatLines.limit).reverse();
  const rollsShown = rolls.slice(0, rollLines.limit);
  const chatDays = dayBreaks(chatNewest, (entry) => entry.createdAt, lang);
  const rollDays = dayBreaks(rollsShown, (roll) => roll.createdAt, lang);

  if (locked) return null;
  /** Every card stands for itself: what one could not load says nothing about the others */
  const card = (state: StreamState<unknown>, empty: string, failed: string) => {
    const view = streamView(state);
    return { loading: view === 'loading', empty: view === 'failed' ? failed : view === 'entries' && state.list?.length === 0 ? empty : null };
  };
  const seeAll = (stream: string) => formatMessage(t.seeAllLabel, { stream });
  const stamp = (at: string) => (
    <time className="shrink-0 text-2xs text-fg-faint" dateTime={at}>
      {time.format(new Date(at))}
    </time>
  );

  return (
    <section className="@container mb-6 space-y-3" aria-label={t.heading}>
      <div className={`grid grid-cols-1 gap-4 @3xl:grid-cols-2 ${encounters ? '@6xl:grid-cols-3' : ''}`}>
          <StreamCard drawing={2} title={t.chat} icon="message-square" tab="chat" seeAll={t.seeAll} seeAllLabel={seeAll(t.chat)} {...card(chatState, c.emptyChat, c.loadFailed)}>
            {chatNewest.map((entry, index) => [
              chatDays[index] && (
                <li key={`day-${entry.id}`}>
                  <OrnamentRule label={chatDays[index]} />
                </li>
              ),
              <li key={entry.id} className="space-y-0.5">
                <p className="flex items-baseline justify-between gap-2 text-2xs">
                  <span className="truncate font-semibold text-fg-secondary">{entry.senderName || c.someone}</span>
                  {stamp(entry.createdAt)}
                </p>
                <p className="whitespace-pre-wrap break-words text-xs text-fg">{entry.text}</p>
              </li>,
            ])}
            {chat.length > chatLines.limit && <OlderLines label={c.older} onMore={chatLines.more} />}
          </StreamCard>
          <StreamCard drawing={3} title={t.rolls} icon="dices" tab="roll" seeAll={t.seeAll} seeAllLabel={seeAll(t.rolls)} {...card(rollState, c.emptyRolls, dictionary.rollStream.loadFailed)}>
            {rollsShown.map((roll, index) => [
              rollDays[index] && (
                <li key={`day-${roll.id}`}>
                  <OrnamentRule label={rollDays[index]} />
                </li>
              ),
              <li key={roll.id}>
                <RollEntry roll={roll} dictionary={dictionary} time={time} someone={c.someone} />
              </li>,
            ])}
            {rolls.length > rollLines.limit && <OlderLines label={c.older} onMore={rollLines.more} />}
          </StreamCard>
          {encounters && (
            <StreamCard drawing={1} title={t.encounter} icon="swords" tab="encounter" seeAll={t.seeAll} seeAllLabel={seeAll(t.encounter)} {...card(encounter, c.emptyEncounter, c.encounterFailed)}>
              {encounterLines.slice(-fightLines.limit).reverse().map((line) => (
                <li key={line.seq}>
                  <EncounterLineItem line={line} combatants={encounterCombatants} time={time} roundLabel={c.encounter.roundDivider} />
                </li>
              ))}
              {encounterLines.length > fightLines.limit && <OlderLines label={c.older} onMore={fightLines.more} />}
            </StreamCard>
          )}
      </div>
    </section>
  );
}
