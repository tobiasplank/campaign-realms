/**
 * The question to DM roles when a fight looks decided (phase E4; split from
 * EncounterRun.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9):
 * end it with this result, go to the loot, answer with a pursuit or fight on.
 * Its painting comes from the pack with all endings, which every fight loads.
 */
import Button from '../base/Button';
import '../../i18n/parts/encounters';
import type { EncounterResult } from '../../lib/encounters/events';
import { artPicturePath } from '../../lib/srd/pictureKinds';
import { useSrdPicture } from '../../lib/srd/useSrdPicture';
import type { Fight } from './fightActions';
import '../../styles/fight.css';

export default function FightDecided({ fight, decided, onPursue, onFightOn }: { fight: Fight; decided: EncounterResult; onPursue: () => void; onFightOn: () => void }) {
  const { dictionary, t, state, busy, onLoot, end } = fight;
  // Opponents who made peace still stand, so nobody was defeated
  const peace = state.combatants.some((item) => item.side === 'enemies' && item.camp !== 'foe' && item.health !== 'defeated');
  const won = decided === 'victory';
  const src = useSrdPicture('end', artPicturePath(won ? 'event-victory' : 'event-defeat'));
  const ends = (
    <Button variant={!won || !onLoot ? 'primary' : undefined} icon="flag" busy={busy === 'end'} disabled={busy !== null} onClick={() => void end(false, decided)}>
      {won ? t.decided.endVictory : t.decided.endDefeat}
    </Button>
  );
  return (
    <section className="realm-fight-decided" aria-labelledby="fight-decided">
      {src && <img src={src} alt="" className="realm-art--brush" />}
      <h2 id="fight-decided" className="realm-fight-heading realm-fight-heading--action">
        {won ? (peace ? dictionary.encounters.factions.peace : t.decided.victory) : t.decided.defeat}
      </h2>
      <p className="max-w-xl text-sm text-fg-secondary">{won ? (state.factions.length > 0 ? dictionary.encounters.factions.victoryHint : t.decided.victoryHint) : t.decided.defeatHint}</p>
      {won && onLoot ? (
        <Button variant="primary" icon="package" busy={busy === 'loot'} disabled={busy !== null} onClick={() => void end(true, 'victory')}>
          {t.endLoot}
        </Button>
      ) : (
        ends
      )}
      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1">
        <Button onClick={onFightOn}>{t.decided.fightOn}</Button>
        {won && onLoot && ends}
        {!won && onLoot && (
          <Button icon="package" busy={busy === 'loot'} disabled={busy !== null} onClick={() => void end(true, 'defeat')}>
            {t.decided.endDefeatDistribute}
          </Button>
        )}
        {!won && (
          <Button icon="footprints" disabled={busy !== null} onClick={onPursue}>
            {dictionary.encounters.pursuit.start}
          </Button>
        )}
      </div>
    </section>
  );
}
