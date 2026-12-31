/**
 * Everyone in the fight in turn order as rows with picture, state and hit
 * points (S1; split from EncounterRun.tsx, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9; redesign, stage 7): a row
 * opens its values, beside the list or in the drawer; DM roles choose several
 * for damage or healing at once.
 */
import type { Dispatch, SetStateAction } from 'react';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightField';
import '../../i18n/parts/vocabulary';
import { isReserved, reservedCombatants } from '../../lib/encounters/arrivals';
import type { Combatant } from '../../lib/encounters/state';
import { hasLeft } from '../../lib/encounters/pause';
import { formatMessage } from '../../lib/ui/format';
import CombatantAvatar from './CombatantAvatar';
import ComeBack, { outLabel } from './ComeBack';
import type { Fight } from './fightActions';
import GroupHp from './GroupHp';
import HpStroke from './HpStroke';
import TurnResults from './TurnResults';
import '../../styles/fight.css';

interface FightCombatantsProps {
  fight: Fight;
  /** DM roles: the combatants chosen for damage or healing at once; null while they choose none */
  picked: ReadonlySet<string> | null;
  onPicked: Dispatch<SetStateAction<ReadonlySet<string> | null>>;
  /** Opens the values of a combatant */
  onDetail: (pid: string) => void;
  /** The combatant whose values stand beside the list (null: none yet); without it they open in a drawer */
  chosen?: string | null;
  /** DM roles in columns: opens the corrections */
  onCorrections?: () => void;
  correcting?: boolean;
}

export default function FightCombatants({ fight, picked, onPicked: setPicked, onDetail: setDetail, chosen, onCorrections, correcting }: FightCombatantsProps) {
  const { dictionary, t, isDm, busy, full, state, loaded, portraits, pcArmor, changeGroupHp } = fight;
  const conditionNames = dictionary.vocabulary.conditions;
  const togglePick = (pid: string, on: boolean) =>
    setPicked((previous) => {
      const next = new Set(previous ?? []);
      if (on) next.add(pid);
      else next.delete(pid);
      return next;
    });
  /** Stayed out after a pursuit; a DM role brings them back */
  const outside = state.combatants.filter((item) => item.away && item.arrives === null && item.there);
  /** Whoever comes in a later round, for DM roles also those players don't know of, or who were called off */
  const coming = [...state.combatants.filter((item) => item.away && (item.arrives !== null || !item.there)), ...(isDm ? reservedCombatants(full) : [])].sort((a, b) => (a.arrives ?? Infinity) - (b.arrives ?? Infinity));
  const whenOf = (item: Combatant) => (item.arrives === null ? t.notComing : formatMessage(!isDm ? t.arrivesIn : isReserved(full, item.pid) ? t.roundSecret : t.roundShort, { round: item.arrives }));
  const foot = isDm && (
    <div className="flex flex-wrap gap-x-5">
      <Button size="sm" icon="list-checks" aria-pressed={picked !== null} onClick={() => setPicked((previous) => (previous ? null : new Set()))}>
        {dictionary.encounters.stage.pickSeveral}
      </Button>
      {onCorrections && (
        <Button size="sm" icon="wrench" aria-pressed={correcting} onClick={onCorrections}>
          {correcting ? t.correctionsDone : t.corrections}
        </Button>
      )}
    </div>
  );
  return (
    <div className="space-y-2">
      {isDm && picked && <GroupHp count={picked.size} busy={busy !== null} dictionary={dictionary} onApply={(group, value) => changeGroupHp(picked, group, value)} />}
      <ol className="realm-surface realm-list-rule realm-picture-rows" aria-label={t.order}>
        {state.combatants
          .filter((item) => !item.away)
          .map((item) => {
            const active = item.pid === state.turn;
            const hp = item.pc ? { hp: item.pc.hp, hpMax: item.pc.hpMax } : isDm && item.hp ? item.hp : (item.revealed ?? null);
            const armor = item.characterId ? pcArmor.get(item.characterId) : isDm ? (item.stats?.ac ?? undefined) : item.revealed?.ac;
            const left = hasLeft(item, loaded.authority);
            const notes = [
              armor === undefined || armor === null ? null : formatMessage(t.acValue, { ac: armor }),
              item.pc ? (item.pc.dead ? t.dead : item.pc.dying ? t.dying : null) : isDm ? (item.health === 'defeated' ? t.health.defeated : null) : t.health[item.health],
              isDm && item.hidden ? t.hiddenFromPlayers : null,
              item.gaveUp ? t.gaveUp : null,
              ...item.conditions.map((condition) => conditionNames[condition]),
              item.concentrating ? t.track.concentrating : null,
              item.dodging ? t.track.dodging : null,
              left ? dictionary.encounters.pause.leftMark : item.awaiting ? dictionary.encounters.pause.awaiting : null,
            ].filter((note): note is string => !!note);
            const results = isDm && state.attacks.some((record) => record.target === item.pid && record.seq > state.turnSeq);
            return (
              <li key={item.pid} id={`combatant-${item.pid}`} className="flex-wrap" aria-current={active ? 'true' : undefined} data-chosen={chosen === item.pid || undefined}>
                {picked ? (
                  <Checkbox checked={picked.has(item.pid)} onChange={(on) => togglePick(item.pid, on)} label={formatMessage(dictionary.encounters.stage.pick, { name: item.name })} hideLabel />
                ) : (
                  <span className="realm-picture-rows__lead">{item.initiative ?? '–'}</span>
                )}
                <button type="button" className="realm-picture-rows__link" aria-pressed={chosen === undefined ? undefined : chosen === item.pid} aria-haspopup={chosen === undefined ? 'dialog' : undefined} onClick={() => setDetail(item.pid)}>
                  <CombatantAvatar combatant={item} portraits={portraits} size="sm" className="realm-fight-portrait" />
                  <span className="min-w-0 flex-1">
                    <span className="realm-picture-rows__name">{item.name}</span>
                    {notes.length > 0 && <span className="realm-picture-rows__detail">{notes.join(', ')}</span>}
                  </span>
                  {hp && (
                    <span className="realm-fight-hp">
                      <span aria-hidden="true">
                        <b>{hp.hp}</b> {formatMessage(dictionary.fightField.own.ofHp, { hpMax: hp.hpMax })}
                      </span>
                      <HpStroke thin hp={hp.hp} hpMax={hp.hpMax} label={formatMessage(t.hpFor, { name: item.name })} text={formatMessage(dictionary.fightField.own.hp, { hp: hp.hp, hpMax: hp.hpMax })} />
                    </span>
                  )}
                </button>
                {results && <TurnResults fight={fight} item={item} className="basis-full pb-1" />}
              </li>
            );
          })}
      </ol>
      {foot}
      {coming.length > 0 && (
        <section className="space-y-2 pt-3" aria-labelledby="fight-coming">
          <h3 id="fight-coming" className="realm-fight-heading">
            {t.onTheWay}
          </h3>
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {coming.map((item) => (
              <li key={item.pid} id={`combatant-${item.pid}`} data-chosen={chosen === item.pid || undefined}>
                <button type="button" className="realm-picture-rows__link" aria-pressed={chosen === undefined ? undefined : chosen === item.pid} aria-haspopup={chosen === undefined ? 'dialog' : undefined} onClick={() => setDetail(item.pid)}>
                  <CombatantAvatar combatant={item} portraits={portraits} size="sm" className="realm-fight-portrait" />
                  <span className="min-w-0 flex-1">
                    <span className="realm-picture-rows__name">{item.name}</span>
                    <span className="realm-picture-rows__detail">{whenOf(item)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {outside.length > 0 && (
        <section className="space-y-2 pt-3" aria-labelledby="fight-outside">
          <h3 id="fight-outside" className="realm-fight-heading">
            {t.out}
          </h3>
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {outside.map((item) => {
              const why = outLabel(dictionary, state, item.pid);
              return (
                <li key={item.pid} id={`combatant-${item.pid}`} className="flex-wrap">
                  <button type="button" className="realm-picture-rows__link" aria-haspopup={chosen === undefined ? 'dialog' : undefined} onClick={() => setDetail(item.pid)}>
                    <CombatantAvatar combatant={item} portraits={portraits} size="sm" className="realm-fight-portrait" />
                    <span className="min-w-0 flex-1">
                      <span className="realm-picture-rows__name">{item.name}</span>
                      {why !== t.out && <span className="realm-picture-rows__detail">{why}</span>}
                    </span>
                  </button>
                  {isDm && <ComeBack fight={fight} item={item} />}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
