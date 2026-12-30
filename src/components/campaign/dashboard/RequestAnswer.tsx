/**
 * Accept and decline beside a player's request on the start page, held back
 * while nobody can tell whose request it is. Loaded with the first request.
 */
import Button from '../../base/Button';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/dashboards';
import type { CardSummary } from '../../../lib/campaign/characterCards';
import { nameStateOf } from '../../../lib/campaign/nameState';
import { playersUnread } from '../../../lib/campaign/playersUnread';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import { AcceptButton, NameHint } from '../workspace/AcceptButton';
import '../../../styles/dashboard.css';

interface RequestAnswerProps {
  characterId: string;
  cards: ReadonlyMap<string, CardSummary>;
  /** Null while the cards are read, false when none could be */
  cardsRead: boolean | null;
  records: readonly CampaignCharacterRecord[];
  busy: boolean;
  disabled: boolean;
  onAccept: () => void;
  onDecline: () => void;
  dictionary: TranslationDictionary;
}

export default function RequestAnswer({ characterId, cards, cardsRead, records, busy, disabled, onAccept, onDecline, dictionary }: RequestAnswerProps) {
  const t = dictionary.campaignDashboard;
  const state = nameStateOf(characterId, cardsRead ? cards : null, records);
  // Declining stays possible unless all names are missing
  const undecided = state === 'unread' && (!cardsRead || playersUnread() !== null);
  return (
    <div className="sm:max-w-xs">
      {cardsRead !== null && <NameHint state={state} dictionary={dictionary} />}
      <div className="flex flex-wrap">
        <AcceptButton variant="ghost" state={state} label={t.accept} busy={busy} disabled={disabled} onAccept={onAccept} dictionary={dictionary} />
        <Button size="sm" variant="ghost" className="realm-open-point__quiet" disabled={disabled || undecided} onClick={onDecline}>
          {t.decline}
        </Button>
      </div>
    </div>
  );
}
