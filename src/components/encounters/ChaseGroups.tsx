/**
 * How a pursuit ended for everyone (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): escaped, caught, out of breath, turned back, with the
 * round; on the end screen and while the pursuit waits for a DM role's
 * decision. Pursuers who simply ran on are left out.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/chase';
import type { ChaseEnd, Combatant } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import Icon, { type IconName } from '../base/Icon';
import CombatantAvatar from './CombatantAvatar';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';

const GROUPS = ['escaped', 'caught', 'breathless', 'stopped', 'open'] as const;
const ICONS: Record<(typeof GROUPS)[number], IconName> = { escaped: 'check-circle', caught: 'lock', breathless: 'hourglass', stopped: 'undo', open: 'footprints' };
const TONES: Record<(typeof GROUPS)[number], string> = {
  escaped: 'border-success-line bg-success-surface text-success',
  caught: 'border-danger-line bg-danger-surface text-danger',
  breathless: 'border-line bg-surface-sunken text-fg-secondary',
  stopped: 'border-line bg-surface-sunken text-fg-secondary',
  open: 'border-line bg-surface-sunken text-fg-secondary',
};

interface ChaseGroupsProps {
  dictionary: TranslationDictionary;
  entries: readonly { combatant: Combatant; end: ChaseEnd }[];
  portraits: ReadonlyMap<string, CharacterPicture>;
}

export default function ChaseGroups({ dictionary, entries, portraits }: ChaseGroupsProps) {
  const t = dictionary.chase.result;
  return (
    <div className="realm-chase-ends">
      {GROUPS.map((group) => {
        const members = entries.filter(({ end }) => (end.fate ? end.fate === group : group === 'open' && end.side === 'quarry'));
        if (members.length === 0) return null;
        return (
          <section key={group} className="min-w-0 space-y-2">
            <h3 className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-serif text-xs ${TONES[group]}`}>
              <Icon name={ICONS[group]} />
              {t.groups[group]}
            </h3>
            <ul className="space-y-2">
              {members.map(({ combatant, end }) => (
                <li key={combatant.pid} className="flex items-center gap-2.5">
                  <CombatantAvatar combatant={combatant} portraits={portraits} size="sm" plain />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-fg">{combatant.name}</p>
                    {end.round !== undefined && <p className="text-xs text-fg-muted">{formatMessage(t.round, { round: end.round })}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
