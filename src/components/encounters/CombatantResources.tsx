/**
 * Limited abilities of a monster or stat block NPC in a running encounter:
 * legendary actions and resistances, Recharge and X/Day entries. Only DM
 * roles see and change them; Recharge rolls happen at the start of the
 * creature's turn in the DM's browser. Rows of the list in CombatantStatus.tsx.
 */
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { formatMessage } from '../../lib/ui/format';
import { LEGENDARY_ACTIONS, LEGENDARY_RESISTANCE } from '../../lib/encounters/events';
import type { Combatant, TrackedResource } from '../../lib/encounters/state';
import '../../styles/fight.css';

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
  const returns = (resource: TrackedResource) =>
    resource.reset === 'turn'
      ? t.perTurn
      : resource.reset === 'recharge'
        ? formatMessage(t.recharge, { range: resource.min === 6 || resource.min === undefined ? '6' : `${resource.min}–6` })
        : t.noReturn;

  return item.resources.map((resource) => {
    const name = resourceName(resource, dictionary);
    const left = resource.max - resource.spent;
    return (
      <li key={resource.key}>
        <span className="min-w-0 flex-1">
          {name}
          <span className="block text-2xs text-fg-secondary">
            {resource.due ? t.due : returns(resource)}
            <span className="sr-only">, {formatMessage(t.left, { left, max: resource.max })}</span>
          </span>
        </span>
        <span className="realm-slot-dots" aria-hidden="true">
          {Array.from({ length: resource.max }, (_, index) => (
            <i key={index} data-left={index < left} />
          ))}
        </span>
        <span className="flex">
          <Button className="realm-btn--icon" icon="minus" aria-label={formatMessage(t.use, { name })} title={formatMessage(t.use, { name })} disabled={busy || left === 0} onClick={() => onUse(resource.key, 1)} />
          <Button className="realm-btn--icon" icon="plus" aria-label={formatMessage(t.regain, { name })} title={formatMessage(t.regain, { name })} disabled={busy || resource.spent === 0} onClick={() => onUse(resource.key, -1)} />
        </span>
      </li>
    );
  });
}
