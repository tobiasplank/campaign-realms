/**
 * The vote for a party's leader (plan
 * 20261211_plan_campaign_dashboard_modules.md, section 3): each of the
 * reader's characters in the party has one voice, which it may change or take
 * back. The database counts.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import ChoiceRows from '../../base/ChoiceRows';
import Dialog from '../../base/Dialog';
import SelectField from '../../base/SelectField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/players';
import { tallyParty, voteOf, type Roster, type RosterAction } from '../../../lib/campaign/roster';
import { formatMessage } from '../../../lib/ui/format';

/** Choice for "no leader" (ids are never empty) */
const NO_LEADER = 'none';

interface VoteDialogProps {
  partyId: string;
  partyName: string;
  /** The reader's characters with a voice */
  voters: readonly string[];
  /** Who can be elected */
  eligible: readonly string[];
  leader: string | null;
  roster: Roster;
  tally: ReturnType<typeof tallyParty>;
  nameOf: (id: string) => string;
  busy: boolean;
  onVote: (action: RosterAction) => Promise<void>;
  onClose: () => void;
  dictionary: TranslationDictionary;
}

export default function VoteDialog({ partyId, partyName, voters, eligible, leader, roster, tally, nameOf, busy, onVote, onClose, dictionary }: VoteDialogProps) {
  const t = dictionary.roster;
  const [voter, setVoter] = useState(voters[0]);
  const current = voteOf(roster, partyId, voter);
  const cast = current === undefined ? null : (current ?? NO_LEADER);
  const [picked, setPicked] = useState<string | null>(null);
  const value = picked ?? cast;
  const votes = (id: string) => {
    const count = tally.counts.get(id) ?? 0;
    return count === 1 ? t.oneVote : formatMessage(t.votes, { count });
  };
  return (
    <Dialog
      open
      size="sm"
      title={partyName}
      description={t.voteHeading}
      onClose={onClose}
      closeLabel={t.close}
      footer={
        <div className="flex w-full flex-col items-center gap-1">
          <Button
            variant="primary"
            className="w-full max-w-80"
            busy={busy}
            disabled={value === null || value === cast}
            onClick={() => void onVote({ action: 'vote', partyId, voterCharacterId: voter, choiceCharacterId: value === NO_LEADER ? null : value })}
          >
            {value === null ? t.voteOpen : value === NO_LEADER ? t.voteForNone : formatMessage(t.voteFor, { character: nameOf(value) })}
          </Button>
          {cast !== null && (
            <Button variant="ghost" disabled={busy} onClick={() => void onVote({ action: 'withdrawVote', partyId, voterCharacterId: voter })}>
              {t.withdrawVote}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4 pb-3">
        {voters.length > 1 && (
          <SelectField
            label={t.voter}
            value={voter}
            options={voters.map((id) => ({ value: id, label: nameOf(id) }))}
            onChange={(next) => {
              setVoter(next);
              setPicked(null);
            }}
          />
        )}
        <ChoiceRows
          label={formatMessage(t.voteAs, { character: nameOf(voter) })}
          hideLabel={voters.length === 1}
          value={value}
          onChange={setPicked}
          options={[
            ...eligible.map((id) => ({ value: id, label: nameOf(id), detail: id === leader ? formatMessage(t.leadsNow, { votes: votes(id) }) : votes(id), disabled: busy })),
            { value: NO_LEADER, label: t.voteNone, detail: votes(''), disabled: busy },
          ]}
        />
        <p className="text-xs text-fg-secondary">{t.voteHint}</p>
        <p className="text-xs text-fg-secondary">{formatMessage(leader ? t.votesToRemove : t.votesNeeded, { needed: tally.needed, eligible: tally.eligible })}</p>
      </div>
    </Dialog>
  );
}
