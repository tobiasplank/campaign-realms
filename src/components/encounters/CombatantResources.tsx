/**
 * Limited abilities of a monster or stat block NPC in a running encounter:
 * legendary actions and resistances, Recharge and X/Day entries. Only DM
 * roles see and change them; Recharge rolls happen at the start of the
 * creature's turn in the DM's browser.
 */
import Button from '../base/Button';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { formatMessage } from '../../lib/ui/format';
import { LEGENDARY_ACTIONS, LEGENDARY_RESISTANCE } from '../../lib/encounters/events';
import type { Combatant, TrackedResource } from '../../lib/encounters/state';

interface CombatantResourcesProps {
  item: Combatant;
  dictionary: TranslationDictionary;
  busy: boolean;
  onUse: (key: string, delta: 1 | -1) => void;
}

/** Display name of a resource; the legendary counters have no printed name */
export function resourceName(resource: TrackedResource, dictionary: TranslationDictionary): string {
  const t = dictionary.encounters.resources;
  if (resource.key === LEGENDARY_ACTIONS) return t.legendaryActions;
  if (resource.key === LEGENDARY_RESISTANCE) return t.legendaryResistance;
  // The use limit in parentheses ("Recharge 5–6", "2/Day") is shown beside the name
  const name = resource.name?.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return name || resource.name || resource.key;
}

export default function CombatantResources({ item, dictionary, busy, onUse }: CombatantResourcesProps) {
  const t = dictionary.encounters.resources;
  if (item.resources.length === 0) return null;

  const returns = (resource: TrackedResource) =>
    resource.reset === 'turn'
      ? t.perTurn
      : resource.reset === 'recharge'
        ? formatMessage(t.recharge, { range: resource.min === 6 || resource.min === undefined ? '6' : `${resource.min}–6` })
        : t.noReturn;

  return (
    <ul className="flex flex-col gap-1.5" aria-label={formatMessage(t.label, { name: item.name })}>
      {item.resources.map((resource) => {
        const name = resourceName(resource, dictionary);
        const left = resource.max - resource.spent;
        return (
          <li key={resource.key} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-fg">{name}</span>
            <span className={left === 0 ? 'text-danger' : 'text-fg-secondary'}>{formatMessage(t.left, { left, max: resource.max })}</span>
            <span className="text-fg-muted">{returns(resource)}</span>
            {resource.due && <Tag variant="warning">{t.due}</Tag>}
            <span className="ml-auto flex items-center gap-1">
              <Button size="sm" variant="ghost" icon="minus" aria-label={formatMessage(t.use, { name })} title={formatMessage(t.use, { name })} disabled={busy || left === 0} onClick={() => onUse(resource.key, 1)} />
              <Button size="sm" variant="ghost" icon="plus" aria-label={formatMessage(t.regain, { name })} title={formatMessage(t.regain, { name })} disabled={busy || resource.spent === 0} onClick={() => onUse(resource.key, -1)} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
