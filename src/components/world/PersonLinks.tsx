/**
 * DM-only links of world persons to an NPC sheet and a stat block
 * (questions 7 and 17): the two pickers of the node form in the world register
 * and the lines of the entry. usePersonLinks.ts loads them. The "Into the fight" link stands in fightLinks.ts.
 */
import Icon from '../base/Icon';
import SelectField from '../base/SelectField';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import type { StatBlockLink, WorldSecretPayload } from '../../lib/world/secret';
import type { PersonLinkData } from './usePersonLinks';
import '../../styles/campaign.css';
import '../../styles/world.css';

type Labels = TranslationDictionary['world']['combat'];

/** Pickers of the node form */
export function PersonLinkFields(props: {
  labels: Labels;
  data: PersonLinkData;
  value: Pick<WorldSecretPayload, 'npcId' | 'statBlock'>;
  onChange: (value: Pick<WorldSecretPayload, 'npcId' | 'statBlock'>) => void;
}) {
  const { labels, data, value } = props;
  const statKey = value.statBlock ? `${value.statBlock.source}:${value.statBlock.ref}` : '';
  const npcOptions = [{ value: '', label: labels.npcNone }, ...data.npcs.map((option) => ({ value: option.ref, label: option.name }))];
  const statOptions = [
    { value: '', label: labels.statBlockNone },
    ...data.statBlocks.filter((option) => !option.disabled || `${option.source}:${option.ref}` === statKey).map((option) => ({ value: `${option.source}:${option.ref}`, label: option.detail ? `${option.name} (${formatMessage(labels.challenge, { cr: option.detail })})` : option.name })),
  ];
  // A link to something that no longer exists keeps its value until changed
  if (value.npcId && !data.npcs.some((option) => option.ref === value.npcId)) npcOptions.push({ value: value.npcId, label: labels.missing });
  if (statKey && !data.statBlocks.some((option) => `${option.source}:${option.ref}` === statKey)) statOptions.push({ value: statKey, label: labels.missing });
  return (
    <fieldset className="space-y-3">
      <legend className="realm-section-title">{labels.legend}</legend>
      <p className="text-2xs text-fg-muted">{labels.hint}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label={labels.npc} value={value.npcId ?? ''} options={npcOptions} onChange={(npcId) => props.onChange({ ...value, npcId: npcId || null })} />
        <SelectField
          label={labels.statBlock}
          value={statKey}
          options={statOptions}
          onChange={(key) => {
            const at = key.indexOf(':');
            const source = key.slice(0, at);
            const statBlock: StatBlockLink | null = key && (source === 'srd' || source === 'creature') ? { source, ref: key.slice(at + 1) } : null;
            props.onChange({ ...value, statBlock });
          }}
        />
      </div>
    </fieldset>
  );
}

/** What the person is linked to, for the details view */
export function PersonLinkSummary({ labels, data, secret }: { labels: Labels; data: PersonLinkData; secret: { payload: Pick<WorldSecretPayload, 'npcId' | 'statBlock'> } | undefined }) {
  if (!secret) return null;
  const { npcId, statBlock } = secret.payload;
  return (
    <ul className="realm-surface realm-list-rule px-4">
      {npcId && (
        <li className="flex items-center gap-3 py-2">
          <Icon name="user" className="text-fg-secondary" />
          {formatMessage(labels.npcLinked, { name: data.nameOf('npc', npcId) ?? labels.missing })}
        </li>
      )}
      {statBlock && (
        <li className="flex items-center gap-3 py-2">
          <Icon name="swords" className="text-fg-secondary" />
          {formatMessage(labels.statLinked, { name: data.nameOf(statBlock.source, statBlock.ref) ?? labels.missing })}
        </li>
      )}
    </ul>
  );
}
