/**
 * Choice of characters by whole adventuring parties or one by one (plan
 * 20261211, sections 3 and 4): used by the distribution and later by wiki
 * audiences. Inactive characters and parties are left out.
 */
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import { membersOf } from '../../../lib/campaign/parties';
import { formatMessage } from '../../../lib/ui/format';
import type { PartyData } from '../workspace/CampaignParties';

export interface PickableCharacter {
  id: string;
  name: string;
  /** Shown under the name, e.g. who plays the character */
  detail?: string;
}

export interface RecipientPickerLabels {
  legend: string;
  all: string;
  none: string;
  /** "{party}" */
  party: string;
  empty: string;
}

interface RecipientPickerProps {
  characters: readonly PickableCharacter[];
  parties: PartyData;
  /** Ids of inactive characters and parties; left out */
  inactive: ReadonlySet<string>;
  selected: readonly string[];
  onChange: (selected: string[]) => void;
  labels: RecipientPickerLabels;
}

export default function RecipientPicker({ characters, parties, inactive, selected, onChange, labels }: RecipientPickerProps) {
  const active = characters.filter((character) => !inactive.has(character.id));
  const chosen = new Set(selected);
  const toggle = (id: string, on: boolean) => onChange(on ? [...new Set([...selected, id])] : selected.filter((entry) => entry !== id));
  const addAll = (ids: readonly string[]) => onChange([...new Set([...selected, ...ids])]);

  if (active.length === 0) return <p className="text-sm text-fg-muted">{labels.empty}</p>;

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-fg">{labels.legend}</legend>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" icon="users" onClick={() => addAll(active.map((character) => character.id))}>
          {labels.all}
        </Button>
        {parties.parties
          .filter((party) => !inactive.has(party.id))
          .map((party) => {
            const members = membersOf(party.id, parties.memberships);
            const ids = active.filter((character) => members.has(character.id)).map((character) => character.id);
            if (ids.length === 0) return null;
            const complete = ids.every((id) => chosen.has(id));
            return (
              <Button key={party.id} size="sm" variant={complete ? 'secondary' : 'ghost'} icon="flag" onClick={() => addAll(ids)}>
                {formatMessage(labels.party, { party: parties.nameOf(party.name) })}
              </Button>
            );
          })}
        {selected.length > 0 && (
          <Button size="sm" variant="ghost" icon="close" onClick={() => onChange([])}>
            {labels.none}
          </Button>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {active.map((character) => (
          <Checkbox
            key={character.id}
            checked={chosen.has(character.id)}
            onChange={(on) => toggle(character.id, on)}
            label={character.name}
            description={character.detail}
          />
        ))}
      </div>
    </fieldset>
  );
}
