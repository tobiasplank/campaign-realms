/**
 * "Latest at the table" on the campaign's overview (plan
 * 20261215_plan_play_streams_and_casting.md, phase P5; redesign, stage 5):
 * the newest lines of chat, dice and running fight together. "All" opens the
 * column "At the table", where members also write. What one of the three could
 * not load is said and never hides the others.
 */
import { useSyncExternalStore, type ReactNode } from 'react';
import Icon from '../../base/Icon';
import { PlaceholderRows } from '../../base/Placeholder';
import PortraitImage from '../../character/PortraitImage';
import OverviewZone from '../dashboard/OverviewZone';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaign';
import type { ChatEntry } from '../../../lib/campaign/chat';
import { faceOf, noOverviewPeople, onOverviewPeople, overviewPeople, type OverviewFace } from '../../../lib/campaign/overviewPeople';
import type { StreamRoll } from '../../../lib/campaign/rollStream';
import { streamView } from '../../../lib/campaign/streamState';
import type { EventLine } from '../../../lib/encounters/describe';
import { openCockpit } from '../../../lib/ui/cockpit';
import { formatMessage } from '../../../lib/ui/format';
import { useCampaignStreams } from '../cockpit/useCampaignStreams';
import { rollView } from './rollLine';
import '../../../styles/dashboard.css';

interface CampaignStreamsProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Encounters module on: lines of the running fight */
  encounters: boolean;
}

const LINES_SHOWN = 3;

type Line = { id: string; at: string } & ({ chat: ChatEntry } | { roll: StreamRoll } | { fight: EventLine });

function Row({ face, name, text, result }: { face: OverviewFace | null | 'fight'; name: string | null; text: ReactNode; result?: string | null }) {
  return (
    <li>
      {face === 'fight' ? (
        <span className="flex size-11 shrink-0 items-center justify-center text-fg-secondary">
          <Icon name="area-encounters" size="1.5rem" />
        </span>
      ) : (
        <PortraitImage portrait={face?.portrait ?? null} art={face?.art} alt="" className="realm-overview-rows__picture" />
      )}
      <span className="min-w-0 flex-1">
        {name && <span className="block truncate font-bold text-fg">{name}</span>}
        <span className="line-clamp-2 break-words text-fg">{text}</span>
      </span>
      {result && <span className="realm-overview-rows__result">{result}</span>}
    </li>
  );
}

export default function CampaignStreams({ lang, userId, campaignId, encounters }: CampaignStreamsProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.campaignStreams;
  const c = dictionary.cockpitChat;
  const { faces } = useSyncExternalStore(onOverviewPeople, overviewPeople, noOverviewPeople);
  const { locked, chat, rolls, encounter } = useCampaignStreams(campaignId, userId, encounters, dictionary);
  if (locked) return null;

  const states = [
    { state: chat, failed: c.loadFailed },
    { state: rolls, failed: dictionary.rollStream.loadFailed },
    ...(encounters ? [{ state: encounter, failed: c.encounterFailed }] : []),
  ];
  const failed = states.filter(({ state }) => streamView(state) === 'failed');
  const loading = states.some(({ state }) => streamView(state) === 'loading');
  const lines: Line[] = [
    ...(chat.list ?? []).map((entry) => ({ id: `chat-${entry.id}`, at: entry.createdAt, chat: entry })),
    ...(rolls.list ?? []).map((roll) => ({ id: `roll-${roll.id}`, at: roll.createdAt, roll })),
    ...(encounter.list ?? []).map((line) => ({ id: `fight-${line.seq}`, at: line.createdAt, fight: line })),
  ];
  const latest = lines.sort((a, b) => b.at.localeCompare(a.at)).slice(0, LINES_SHOWN);

  const row = (line: Line) => {
    if ('fight' in line) return <Row key={line.id} face="fight" name={null} text={line.fight.text} result={line.fight.badge?.value} />;
    if ('chat' in line) {
      const face = faceOf(faces, line.chat.senderId);
      return <Row key={line.id} face={face} name={line.chat.senderName || c.someone} text={formatMessage(t.said, { text: line.chat.text })} />;
    }
    const view = rollView(line.roll, dictionary);
    return (
      <Row
        key={line.id}
        face={faceOf(faces, line.roll.senderId, line.roll.characterName)}
        name={line.roll.characterName || line.roll.senderName || c.someone}
        text={
          <>
            {view.title}
            {view.formula && !view.scores && <span className="text-2xs text-fg-secondary"> {view.formula}</span>}
          </>
        }
        result={view.scores ? null : view.result}
      />
    );
  };

  return (
    <OverviewZone
      place="table"
      title={t.heading}
      actions={
        <button type="button" className="realm-btn realm-btn--ghost realm-btn--sm" aria-label={t.seeAllLabel} onClick={() => openCockpit('all')}>
          {t.seeAll}
        </button>
      }
    >
      {failed.map(({ failed: text }) => (
        <p key={text} className="py-1 text-warning">
          {text}
        </p>
      ))}
      {latest.length > 0 && <ol className="realm-list-rule realm-overview-rows">{latest.map(row)}</ol>}
      {latest.length === 0 && loading && <PlaceholderRows count={LINES_SHOWN} className="h-16" />}
      {latest.length === 0 && !loading && failed.length < states.length && <p className="text-fg-secondary">{t.empty}</p>}
    </OverviewZone>
  );
}
