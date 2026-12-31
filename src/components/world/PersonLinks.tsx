/**
 * DM-only links of world persons to an NPC sheet and a stat block
 * (questions 7 and 17): loading and the two pickers of the node form in the
 * world register. The "Into the fight" link stands in fightLinks.ts.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '../base/Icon';
import { reportFailure } from '../base/Later';
import SelectField from '../base/SelectField';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { formatMessage } from '../../lib/ui/format';
import type { SourceOption } from '../../lib/encounters/sources';
import { loadWorldSecrets, type OpenWorldSecret } from '../../lib/world';
import type { StatBlockLink, WorldSecretPayload } from '../../lib/world/secret';
import '../../styles/campaign.css';
import '../../styles/world.css';

type Labels = TranslationDictionary['world']['combat'];

export interface PersonLinkData {
  secrets: Map<string, OpenWorldSecret>;
  npcs: SourceOption[];
  statBlocks: SourceOption[];
  /** Name of an NPC or stat block, by `<source>:<ref>` */
  nameOf: (source: string, ref: string) => string | null;
  reload: () => Promise<void>;
}

/** DM roles only; `enabled` false skips loading */
export function usePersonLinks(campaignId: string, keys: CampaignKeys | null, identity: Identity, locale: string, enabled: boolean): PersonLinkData | null {
  const [secrets, setSecrets] = useState<Map<string, OpenWorldSecret> | null>(null);
  const [sources, setSources] = useState<{ npcs: SourceOption[]; statBlocks: SourceOption[] } | null>(null);

  const reload = useCallback(async () => {
    if (!keys) return;
    setSecrets(await loadWorldSecrets(campaignId, keys, identity));
  }, [campaignId, keys, identity]);

  useEffect(() => {
    if (!enabled || !keys) return;
    let active = true;
    // Only DM roles read the sources, so players never load the encounters' files (fix plan S8)
    const loadSources = async () => (await import('../../lib/encounters/sources')).loadEncounterSources(campaignId, keys, identity, [], locale);
    void Promise.all([loadWorldSecrets(campaignId, keys, identity), loadSources()])
      .then(([loaded, options]) => {
        if (!active) return;
        setSecrets(loaded);
        const byName = (a: SourceOption, b: SourceOption) => a.name.localeCompare(b.name, locale);
        setSources({ npcs: [...options.npcs].sort(byName), statBlocks: [...options.creatures.sort(byName), ...options.srd.sort(byName)] });
      })
      .catch((err: unknown) => {
        console.error('[world] Loading person links failed:', err);
        if (active) reportFailure(err, false);
      });
    return () => {
      active = false;
    };
  }, [enabled, campaignId, keys, identity, locale]);

  const names = useMemo(() => new Map([...(sources?.npcs ?? []), ...(sources?.statBlocks ?? [])].map((option) => [`${option.source}:${option.ref}`, option.name])), [sources]);
  if (!enabled || !secrets || !sources) return null;
  return { secrets, npcs: sources.npcs, statBlocks: sources.statBlocks, nameOf: (source, ref) => names.get(`${source}:${ref}`) ?? null, reload };
}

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
export function PersonLinkSummary({ labels, data, secret }: { labels: Labels; data: PersonLinkData; secret: OpenWorldSecret | undefined }) {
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
