/**
 * Party step of the character wizard in a campaign (plan section 7.9): the
 * player chooses the adventuring parties, and the options unlocked for them
 * follow. A new character asks to join once it joins the campaign; a
 * character already in the campaign asks right away. The DM accepts.
 */
import Icon from '../../base/Icon';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { TranslationDictionary } from '../../../i18n/en';
import { PartyAssign } from '../../campaign/workspace/CampaignParties';
import { ChoiceList, ChoiceRow } from './choice';
import type { PartyData } from '../../campaign/workspace/usePartyData';

export interface WizardParties {
  campaignId: string;
  data: PartyData;
  /** Id of the character when it is already in the campaign */
  memberId: string | null;
  /** Parties chosen for a character that is not in the campaign yet */
  chosen: string[];
  setChosen: (next: string[]) => void;
}

interface StepPartyProps {
  parties: WizardParties;
  t: TranslationDictionary['characterWizard']['partyStep'];
  dictionary: TranslationDictionary;
}

export default function StepParty({ parties, t, dictionary }: StepPartyProps) {
  const { data, memberId, chosen, setChosen } = parties;
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.title} description={data.ready && data.parties.length === 1 ? t.textOne : t.text} />
      {!data.ready ? (
        <p className="flex items-center gap-2 text-sm text-fg-secondary">
          <Icon name="loader" className="animate-spin text-accent" />
          {t.loading}
        </p>
      ) : memberId ? (
        <PartyAssign campaignId={parties.campaignId} characterId={memberId} isDm={false} data={data} dictionary={dictionary} />
      ) : (
        <ChoiceList label={t.title} role="checkbox">
          {data.parties.map((party) => (
            <ChoiceRow
              key={party.id}
              role="checkbox"
              title={data.nameOf(party.name)}
              checked={chosen.includes(party.id)}
              onSelect={() => setChosen(chosen.includes(party.id) ? chosen.filter((id) => id !== party.id) : [...chosen, party.id])}
            />
          ))}
        </ChoiceList>
      )}
      <p className="text-sm text-fg-secondary">{memberId ? t.memberHint : t.newHint}</p>
    </div>
  );
}
