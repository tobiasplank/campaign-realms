/**
 * The question to DM roles when a fight looks decided (phase E4; split from
 * EncounterRun.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9):
 * end it with this result, go to the loot, answer with a pursuit or fight on.
 */
import Alert from '../base/Alert';
import Button from '../base/Button';
import '../../i18n/parts/encounters';
import type { EncounterResult } from '../../lib/encounters/events';
import type { Fight } from './fightActions';

export default function FightDecided({ fight, decided, onPursue, onFightOn }: { fight: Fight; decided: EncounterResult; onPursue: () => void; onFightOn: () => void }) {
  const { dictionary, t, state, busy, onLoot, end } = fight;
  // Opponents who made peace still stand, so nobody was defeated
  const peace = state.combatants.some((item) => item.side === 'enemies' && item.camp !== 'foe' && item.health !== 'defeated');
  return (
    <Alert tone={decided === 'victory' ? 'success' : 'warning'}>
      <span className="block font-semibold">{decided === 'victory' ? (peace ? dictionary.encounters.factions.peace : t.decided.victory) : t.decided.defeat}</span>
      <span className="block">{decided === 'victory' ? (state.factions.length > 0 ? dictionary.encounters.factions.victoryHint : t.decided.victoryHint) : t.decided.defeatHint}</span>
      <span className="mt-2 flex flex-wrap gap-2">
        {decided === 'victory' && onLoot && (
          <Button size="sm" variant="primary" icon="package" busy={busy === 'loot'} disabled={busy !== null} onClick={() => void end(true, 'victory')}>
            {t.endLoot}
          </Button>
        )}
        {decided === 'defeat' && onLoot && (
          <Button size="sm" variant="secondary" icon="package" busy={busy === 'loot'} disabled={busy !== null} onClick={() => void end(true, 'defeat')}>
            {t.decided.endDefeatDistribute}
          </Button>
        )}
        <Button size="sm" variant="secondary" icon="flag" busy={busy === 'end'} disabled={busy !== null} onClick={() => void end(false, decided)}>
          {decided === 'victory' ? t.decided.endVictory : t.decided.endDefeat}
        </Button>
        {decided === 'defeat' && (
          <Button size="sm" variant="secondary" icon="footprints" disabled={busy !== null} onClick={onPursue}>
            {dictionary.encounters.pursuit.start}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onFightOn}>
          {t.decided.fightOn}
        </Button>
      </span>
    </Alert>
  );
}
