/**
 * How a pursuit ended for everyone (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): escaped, caught, out of breath, turned back, with the
 * round, one row each; on the end screen and while the pursuit waits for a DM role's
 * decision. Pursuers who simply ran on are left out.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/chase';
import type { ChaseEnd, Combatant } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import PictureRow from '../base/PictureRow';
import CombatantAvatar from './CombatantAvatar';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';

const GROUPS = ['escaped', 'caught', 'breathless', 'stopped', 'open'] as const;
const TONES: Record<(typeof GROUPS)[number], string> = { escaped: 'text-gold', caught: 'text-danger', breathless: 'text-fg', stopped: 'text-fg', open: 'text-fg' };

interface ChaseGroupsProps {
  dictionary: TranslationDictionary;
  entries: readonly { combatant: Combatant; end: ChaseEnd }[];
  portraits: ReadonlyMap<string, CharacterPicture>;
}

export default function ChaseGroups({ dictionary, entries, portraits }: ChaseGroupsProps) {
  const t = dictionary.chase.result;
  return (
    <ul className="realm-surface realm-list-rule realm-picture-rows">
      {GROUPS.flatMap((group) =>
        entries
          .filter(({ end }) => (end.fate ? end.fate === group : group === 'open' && end.side === 'quarry'))
          .map(({ combatant, end }) => (
            <PictureRow
              key={combatant.pid}
              picture={<CombatantAvatar combatant={combatant} portraits={portraits} size="sm" plain className="realm-fight-portrait" />}
              name={combatant.name}
              detail={end.round === undefined ? undefined : formatMessage(t.round, { round: end.round })}
              end={<b className={`pe-3 text-xs ${TONES[group]}`}>{t.groups[group]}</b>}
            />
          )),
      )}
    </ul>
  );
}
