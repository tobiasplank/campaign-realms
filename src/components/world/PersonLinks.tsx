/**
 * DM-only links of world persons to an NPC sheet and a stat block
 * (questions 7 and 17): loading, the two pickers of the node form and the
 * "Into the fight" link to the encounters page. Used by the world register
 * and by shops (merchants are persons).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '../base/Icon';
import SelectField from '../base/SelectField';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { formatMessage } from '../../lib/ui/format';
import { loadEncounterSources, type SourceOption } from '../../lib/encounters/sources';
import { loadWorldSecrets, type OpenWorldSecret } from '../../lib/world';
import { fightParam, fighterOf, type StatBlockLink, type WorldSecretPayload } from '../../lib/world/secret';
import { fightLabelTarget, storeHandoff } from '../../lib/ui/handoff';
import { PARTICIPANT_LABEL_MAX } from '../../lib/encounters/prepared';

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
    void Promise.all([loadWorldSecrets(campaignId, keys, identity), loadEncounterSources(campaignId, keys, identity, [], locale)])
      .then(([loaded, options]) => {
        if (!active) return;
        setSecrets(loaded);
        const byName = (a: SourceOption, b: SourceOption) => a.name.localeCompare(b.name, locale);
        setSources({ npcs: [...options.npcs].sort(byName), statBlocks: [...options.creatures.sort(byName), ...options.srd.sort(byName)] });
      })
      .catch((err) => console.error('[world] Loading person links failed:', err));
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
    ...data.statBlocks.map((option) => ({ value: `${option.source}:${option.ref}`, label: option.detail ? `${option.name} (${formatMessage(labels.challenge, { cr: option.detail })})` : option.name })),
  ];
  // A link to something that no longer exists keeps its value until changed
  if (value.npcId && !data.npcs.some((option) => option.ref === value.npcId)) npcOptions.push({ value: value.npcId, label: labels.missing });
  if (statKey && !data.statBlocks.some((option) => `${option.source}:${option.ref}` === statKey)) statOptions.push({ value: statKey, label: labels.missing });
  return (
    <fieldset className="space-y-3 rounded-lg border border-line-subtle p-3">
      <legend className="px-1 text-xs font-semibold text-fg-secondary">{labels.legend}</legend>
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

/** URL of the encounters page that brings the person into the fight; null when nothing is linked. Never carries the name (WP-03) */
export function fightHref(encountersHref: string | null, secret: Pick<WorldSecretPayload, 'npcId' | 'statBlock'> | null | undefined): string | null {
  const fighter = fighterOf(secret);
  if (!encountersHref || !fighter) return null;
  return `${encountersHref}?fight=${encodeURIComponent(fightParam(fighter))}`;
}

/** Hands the person's name to the encounters page in this tab (on click of the fight link) */
export function rememberFightLabel(secret: Pick<WorldSecretPayload, 'npcId' | 'statBlock'> | null | undefined, name: string): void {
  const fighter = fighterOf(secret);
  if (fighter) storeHandoff(fightLabelTarget(fightParam(fighter)), name, PARTICIPANT_LABEL_MAX);
}

/** What the person is linked to, for the details view */
export function PersonLinkSummary({ labels, data, secret }: { labels: Labels; data: PersonLinkData; secret: OpenWorldSecret | undefined }) {
  if (!secret) return null;
  const { npcId, statBlock } = secret.payload;
  return (
    <ul className="space-y-0.5 text-xs text-fg-secondary">
      {npcId && (
        <li className="flex items-center gap-1">
          <Icon name="user" className="text-fg-muted" />
          {formatMessage(labels.npcLinked, { name: data.nameOf('npc', npcId) ?? labels.missing })}
        </li>
      )}
      {statBlock && (
        <li className="flex items-center gap-1">
          <Icon name="swords" className="text-fg-muted" />
          {formatMessage(labels.statLinked, { name: data.nameOf(statBlock.source, statBlock.ref) ?? labels.missing })}
        </li>
      )}
    </ul>
  );
}
