/**
 * "Waiting for you" beside the characters (redesign, stage 9): what players
 * ask a DM role for, with both answers. Accepting is held back while nobody
 * can tell whose request it is (AcceptButton.tsx).
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import { AcceptButton, NameHint } from '../workspace/AcceptButton';
import PortraitImage from '../../character/PortraitImage';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/players';
import { AlreadyDecidedError } from '../../../lib/campaign/alreadyDecided';
import { LevelUnknownError } from '../../../lib/campaign/trustedEntries';
import type { CardSummary } from '../../../lib/campaign/characterCards';
import { nameStateOf } from '../../../lib/campaign/nameState';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import { showToast } from '../../../lib/ui/toast';
import '../../../styles/party.css';

export interface WaitingEntry {
  id: string;
  characterId: string;
  text: string;
  detail?: string;
  acceptLabel: string;
  answer: (accepted: boolean) => Promise<void>;
}

interface WaitingListProps {
  entries: readonly WaitingEntry[];
  /** Requests for items, which are answered with the distribution */
  items: { count: string; href: string } | null;
  cards: ReadonlyMap<string, CardSummary>;
  /** Null while the cards are read, false when none could be */
  cardsRead: boolean | null;
  records: readonly CampaignCharacterRecord[];
  /** After any answer, also one that came too late */
  onAnswered: () => void;
  dictionary: TranslationDictionary;
}

export default function WaitingList({ entries, items, cards, cardsRead, records, onAnswered, dictionary }: WaitingListProps) {
  const t = dictionary.players.waiting;
  const [busy, setBusy] = useState<string | null>(null);
  const answer = async (entry: WaitingEntry, accepted: boolean) => {
    setBusy(entry.id);
    try {
      await entry.answer(accepted);
      showToast(accepted ? t.accepted : t.declined);
      onAnswered();
    } catch (err) {
      if (err instanceof AlreadyDecidedError) {
        showToast(dictionary.ui.alreadyDecided, 'info');
        onAnswered();
      } else {
        console.error('[players] Answering a request failed:', err instanceof Error ? err.name : 'unknown');
        if (err instanceof LevelUnknownError) showToast(t.levelUnknown, 'warning');
        else showToast(dictionary.roster.failed, 'danger');
      }
    } finally {
      setBusy(null);
    }
  };
  return (
    <ul className="realm-surface realm-list-rule">
      {entries.map((entry) => {
        const card = cards.get(entry.characterId);
        const state = nameStateOf(entry.characterId, cardsRead ? cards : null, records);
        return (
          <li key={entry.id} className="realm-waiting">
            <PortraitImage portrait={card?.portrait ?? null} art={card?.art} alt="" className="realm-picture-rows__picture" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{entry.text}</p>
              {entry.detail && <p className="text-xs text-fg-secondary">{entry.detail}</p>}
              {cardsRead !== null && <NameHint state={state} dictionary={dictionary} />}
              <div className="realm-waiting__answers">
                <Button size="sm" variant="danger" disabled={busy !== null || (state === 'unread' && !cardsRead)} onClick={() => void answer(entry, false)}>
                  {t.decline}
                </Button>
                <AcceptButton variant="ghost" state={state} label={entry.acceptLabel} busy={busy === entry.id} disabled={busy !== null} onAccept={() => void answer(entry, true)} dictionary={dictionary} />
              </div>
            </div>
          </li>
        );
      })}
      {items && (
        <li>
          <a href={items.href} className="realm-waiting realm-waiting--link">
            <Icon name="package" className="text-xl text-fg-secondary" />
            <span className="min-w-0 flex-1 text-sm font-semibold">{items.count}</span>
            <Icon name="chevron-right" />
          </a>
        </li>
      )}
    </ul>
  );
}
