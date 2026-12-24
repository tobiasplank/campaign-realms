/**
 * The combatants beside the turn as short rows (S1; split from
 * EncounterRun.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9):
 * a row opens its full controls in the drawer; DM roles choose several for
 * damage or healing at once.
 */
import type { Dispatch, SetStateAction } from 'react';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Icon from '../base/Icon';
import ProgressBar from '../base/ProgressBar';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import { hasLeft } from '../../lib/encounters/pause';
import { formatMessage } from '../../lib/ui/format';
import CombatantAvatar from './CombatantAvatar';
import ComeBack, { outLabel } from './ComeBack';
import type { Fight } from './fightActions';
import GroupHp from './GroupHp';
import TurnResults from './TurnResults';

interface FightCombatantsProps {
  fight: Fight;
  /** DM roles: the combatants chosen for damage or healing at once; null while they choose none */
  picked: ReadonlySet<string> | null;
  onPicked: Dispatch<SetStateAction<ReadonlySet<string> | null>>;
  /** Opens the drawer of a combatant */
  onDetail: (pid: string) => void;
}

export default function FightCombatants({ fight, picked, onPicked: setPicked, onDetail: setDetail }: FightCombatantsProps) {
  const { dictionary, t, lang, isDm, busy, state, loaded, portraits, changeGroupHp } = fight;
  const conditionNames = dictionary.vocabulary.conditions;
  const andList = new Intl.ListFormat(lang, { type: 'conjunction' });
  const togglePick = (pid: string, on: boolean) =>
    setPicked((previous) => {
      const next = new Set(previous ?? []);
      if (on) next.add(pid);
      else next.delete(pid);
      return next;
    });
  /** Stayed out after a pursuit; a DM role brings them back */
  const outside = state.combatants.filter((item) => item.away);
  return (
    <div className="space-y-2">
    {isDm && (
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button size="sm" variant="ghost" icon="list-checks" aria-pressed={picked !== null} onClick={() => setPicked((previous) => (previous ? null : new Set()))}>
          {dictionary.encounters.stage.pickSeveral}
        </Button>
      </div>
    )}
    {isDm && picked && <GroupHp count={picked.size} busy={busy !== null} dictionary={dictionary} onApply={(group, value) => changeGroupHp(picked, group, value)} />}
    <ol className="space-y-1.5" aria-label={t.order}>
      {state.combatants.filter((item) => !item.away).map((item) => {
        const active = item.pid === state.turn;
        const hp = item.pc ? { hp: item.pc.hp, hpMax: item.pc.hpMax } : isDm && item.hp ? item.hp : null;
        const health = item.pc ? (item.pc.dead ? t.dead : item.pc.dying ? t.dying : null) : isDm ? null : t.health[item.health];
        const marks = [...item.conditions.map((condition) => conditionNames[condition]), ...(item.concentrating ? [t.track.concentrating] : []), ...(item.dodging ? [t.track.dodging] : [])];
        return (
          <li key={item.pid} id={`combatant-${item.pid}`} className={`flex flex-wrap items-center rounded-lg border ${active ? 'border-line-accent bg-surface-hover' : 'border-line-subtle bg-surface'}`}>
            {picked && <Checkbox className="pl-2" checked={picked.has(item.pid)} onChange={(on) => togglePick(item.pid, on)} label={formatMessage(dictionary.encounters.stage.pick, { name: item.name })} hideLabel />}
            <button type="button" className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left" aria-current={active ? 'true' : undefined} aria-haspopup="dialog" onClick={() => setDetail(item.pid)}>
              <span className="w-7 shrink-0 text-center font-mono text-sm font-bold text-gold">{item.initiative ?? '–'}</span>
              <CombatantAvatar combatant={item} portraits={portraits} size="sm" />
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="flex items-center gap-1 text-sm font-semibold text-fg">
                  {active && <Icon name="chevron-right" className="text-accent" />}
                  <span className="truncate">{item.name}</span>
                  {isDm && item.hidden && <Icon name="eye-off" label={t.hiddenFromPlayers} className="text-fg-muted" />}
                </span>
                {hp && <ProgressBar value={hp.hp} max={hp.hpMax} label={formatMessage(t.hpValue, { hp: hp.hp, hpMax: hp.hpMax })} aside={`${hp.hp}/${hp.hpMax}`} />}
                {(item.awaiting || hasLeft(item, loaded.authority)) && (
                  <span className="flex items-center gap-1 text-2xs text-fg-muted">
                    <Icon name={hasLeft(item, loaded.authority) ? 'log-out' : 'hourglass'} />
                    {hasLeft(item, loaded.authority) ? dictionary.encounters.pause.leftMark : dictionary.encounters.pause.awaiting}
                  </span>
                )}
                {(health || marks.length > 0 || item.gaveUp) && (
                  <span className="block truncate text-2xs text-warning">{[health, item.gaveUp ? t.gaveUp : null, marks.length > 0 ? andList.format(marks) : null].filter(Boolean).join(' · ')}</span>
                )}
              </span>
            </button>
            {isDm && <TurnResults fight={fight} item={item} className="basis-full px-2 pb-2" />}
          </li>
        );
      })}
    </ol>
    {outside.length > 0 && (
      <section className="space-y-1.5 pt-2" aria-labelledby="fight-outside">
        <h3 id="fight-outside" className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">
          {t.out}
        </h3>
        <ul className="space-y-1.5">
          {outside.map((item) => {
            const why = outLabel(dictionary, state, item.pid);
            return (
              <li key={item.pid} id={`combatant-${item.pid}`} className="space-y-2 rounded-lg border border-line-subtle bg-surface px-2 py-1.5">
                <button type="button" className="flex w-full min-w-0 items-center gap-2 text-left" aria-haspopup="dialog" onClick={() => setDetail(item.pid)}>
                  <CombatantAvatar combatant={item} portraits={portraits} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-fg">{item.name}</span>
                    {why !== t.out && <span className="block text-2xs text-fg-muted">{why}</span>}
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
