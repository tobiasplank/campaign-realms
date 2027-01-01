/**
 * Who took a quest, or the button to take it (phase Q2): characters take
 * single quests, leaders and deputies party quests, DM roles both. The same
 * on the paper of a quest and on its page.
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import SelectField from '../base/SelectField';
import { usePaper } from '../paper/context';
import PaperButton, { PaperAsk } from '../paper/PaperButton';
import type { NamedOption } from './QuestsApp';
import '../../i18n/parts/quests';
import type { TranslationDictionary } from '../../i18n/en';
import type { Roster } from '../../lib/campaign/roster';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { formatMessage } from '../../lib/ui/format';
import type { OpenQuest, QuestAcceptance as Accepted, QuestRecipients } from '../../lib/quests';
import { questKindOf } from '../../lib/quests/quest';

export default function QuestAcceptance(props: {
  quest: OpenQuest;
  t: TranslationDictionary['quests'];
  isDm: boolean;
  busy: boolean;
  acceptance: Accepted | null;
  roster: Roster;
  memberships: QuestRecipients['memberships'];
  ownCharacters: NamedOption[];
  parties: NamedOption[];
  nameOfParty: (id: string) => string;
  nameOfCharacter: (id: string) => string;
  onAccept: (characterId: string | null, partyId: string | null) => void;
  onWithdraw: (acceptance: Accepted) => void;
}) {
  const { t, acceptance, isDm } = props;
  const a = t.acceptance;
  const [asking, setAsking] = useState(false);
  const box = usePaper() ? '' : 'realm-surface p-4';
  const kind = questKindOf(props.quest.payload);
  // Parties the reader may accept for: their character leads it or is its deputy
  const leading = useMemo(() => {
    const own = new Set(props.ownCharacters.map((character) => character.id));
    return props.roster.settings.flatMap((settings) => {
      const actor = [settings.leaderCharacterId, settings.deputyCharacterId].find((id) => id && own.has(id) && props.memberships.some((row) => row.partyId === settings.partyId && row.characterId === id && row.status === 'active'));
      return actor ? [{ partyId: settings.partyId, characterId: actor }] : [];
    });
  }, [props.ownCharacters, props.roster, props.memberships]);
  const choices = kind === 'single' ? (isDm ? props.ownCharacters.length > 0 ? props.ownCharacters : [] : props.ownCharacters) : [];
  const [character, setCharacter] = useState(choices[0]?.id ?? '');
  const partyChoices = kind === 'party' ? (isDm ? props.parties.map((party) => ({ partyId: party.id, characterId: null as string | null })) : leading) : [];
  const [party, setParty] = useState(partyChoices[0]?.partyId ?? '');

  if (acceptance) {
    const character = acceptance.characterId ? props.nameOfCharacter(acceptance.characterId) : null;
    // Without a character a DM accepted for the party, or the character is gone: only the party is certain
    const who = !acceptance.partyId
      ? formatMessage(a.byCharacter, { character: character ?? t.unknown })
      : formatMessage(character ? a.byParty : a.forParty, { party: props.nameOfParty(acceptance.partyId), character: character ?? '' });
    return (
      <div className={`space-y-3 ${box}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm text-fg">
            <Icon name="handshake" className="text-accent" />
            {who}
          </p>
          {isDm && !asking && (
            <PaperButton icon="undo" onClick={() => setAsking(true)} disabled={props.busy}>
              {a.withdraw}
            </PaperButton>
          )}
        </div>
        {asking && (
          <PaperAsk
            question={a.withdrawConfirm}
            confirm={a.withdraw}
            cancel={t.form.cancel}
            icon="undo"
            busy={props.busy}
            onConfirm={() => {
              setAsking(false);
              props.onWithdraw(acceptance);
            }}
            onCancel={() => setAsking(false)}
          />
        )}
      </div>
    );
  }

  const hint = kind === 'single' ? choices.length > 0 && a.singleHint : partyChoices.length === 1 ? formatMessage(a.partyHint, { party: props.nameOfParty(partyChoices[0].partyId) }) : partyChoices.length > 1 && a.partiesHint;
  return (
    <div className={`space-y-3 ${box}`}>
      {hint && <p className="text-fg-secondary">{hint}</p>}
      {kind === 'single' && choices.length > 0 && (
        <div className="flex flex-wrap items-end justify-center gap-2">
          {choices.length > 1 && <SelectField label={a.character} value={character} onChange={setCharacter} options={choices.map((entry) => ({ value: entry.id, label: entry.name }))} />}
          <Button variant="primary" className="realm-btn--wraps" onClick={() => props.onAccept(character || choices[0].id, null)} disabled={props.busy}>
            {choices.length === 1 ? formatMessage(a.acceptAs, { character: choices[0].name }) : a.accept}
          </Button>
        </div>
      )}
      {kind === 'party' && partyChoices.length > 0 && (
        <div className="flex flex-wrap items-end justify-center gap-2">
          {partyChoices.length > 1 && <SelectField label={a.party} value={party} onChange={setParty} options={partyChoices.map((entry) => ({ value: entry.partyId, label: props.nameOfParty(entry.partyId) }))} />}
          <Button
            variant="primary"
            className="realm-btn--wraps"
            onClick={() => {
              const chosen = partyChoices.find((entry) => entry.partyId === party) ?? partyChoices[0];
              props.onAccept(chosen.characterId, chosen.partyId);
            }}
            disabled={props.busy}
          >
            {partyChoices.length === 1 ? formatMessage(a.acceptFor, { party: props.nameOfParty(partyChoices[0].partyId) }) : a.accept}
          </Button>
        </div>
      )}
      {((kind === 'single' && choices.length === 0) || (kind === 'party' && partyChoices.length === 0)) && <p className="text-fg-secondary">{(isDm ? null : playersUnread()) ?? (kind === 'single' ? a.noCharacter : a.noLead)}</p>}
    </div>
  );
}
