/**
 * What a player sees from the moment their character is caught in a pursuit
 * (plan documentation/20261221_plan_next_stage/05_pursuits_and_factions.md,
 * phase 5, house rule): that the flight is over for them and who still runs.
 * Loads only then, and its painting with it; without a painting, or when no
 * humanoid pursues (`useChains`), the words stand alone.
 */
import '../../i18n/parts/chase';
import type { TranslationDictionary } from '../../i18n/en';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { huntersOf, pursuitStanding, trackDecided } from '../../lib/encounters/pursuitState';
import type { FightReader } from '../../lib/encounters/reader';
import type { Say } from '../../lib/ui/address';
import { formatMessage } from '../../lib/ui/format';
import Artwork from '../base/Artwork';
import Icon from '../base/Icon';
import { useChains } from './useChains';
import styles from '../../styles/fight.late.css?url';

/** By address, so that the pages of a fight start without them */
export { styles };

interface PursuitCaughtProps {
  dictionary: TranslationDictionary;
  lang: string;
  state: EncounterState;
  /** The member's characters that were caught */
  caught: readonly Combatant[];
  you: FightReader;
  say: Say;
}

export default function PursuitCaught({ dictionary, lang, state, caught, you, say }: PursuitCaughtProps) {
  const t = dictionary.chase.caught;
  const list = (names: string[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(names);
  /** Only who hunted them: another pursuit may run at the same time */
  const pursuers = new Set(caught.flatMap((item) => (state.track ? huntersOf(state.track, item.pid) : [])));
  const chains = useChains(state.combatants.filter((item) => pursuers.has(item.pid)));
  const one = caught.length === 1;
  const forYou = one && you.has(caught[0].pid);
  const fleeing = new Set(trackDecided(state) ? [] : (state.track?.pursuits ?? []).flatMap((pursuit) => pursuitStanding(state, pursuit)?.quarry.map(({ runner }) => runner.pid) ?? []));
  const names = state.combatants.filter((item) => fleeing.has(item.pid)).map((item) => item.name);
  return (
    <section className="realm-chase-caught overflow-hidden rounded-xl border border-line-gold bg-surface md:flex md:items-center" role="status">
      {chains && (
        <div className="realm-encounter-summary__picture md:w-1/2 md:max-w-md" data-art="event-caught">
          <Artwork id="event-caught" sizes="(min-width: 48rem) 28rem, 100vw" eager />
        </div>
      )}
      <div className="min-w-0 flex-1 space-y-1 p-4">
        <h3 className="flex items-center gap-2 font-serif text-xl font-semibold text-heading">
          <Icon name="lock" className="shrink-0 text-gold" />
          {say(one ? t.one : t.other, { names: caught.map((item) => item.pid) })}
        </h3>
        <p className="text-sm text-fg-secondary">{forYou ? t.waits : t.waitsOther}</p>
        {names.length > 0 && <p className="text-sm text-fg-secondary">{formatMessage(t.running, { names: list(names) })}</p>}
      </div>
    </section>
  );
}
