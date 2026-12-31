/**
 * Ending a pursuit by hand (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): DM roles say what became of whoever fled. Ending it is the
 * way out; "Back to the fight" stands there only once someone fights on, and
 * only those and the pursuers that still ran go back. Asked for as a way back
 * (`toFight`), whoever still runs fights on unless something else is picked.
 */
import { useState } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import { rollInitiative } from '../../lib/encounters/events';
import { chaseEnding, quarryFate, type EndChoice } from '../../lib/encounters/pursuitState';
import { fightersAfter, returnToFight, roundAfter, roundsLater, unopposed } from '../../lib/encounters/returnToFight';
import { formatMessage } from '../../lib/ui/format';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import Tag from '../base/Tag';
import CombatantAvatar from './CombatantAvatar';
import type { Fight } from './fightActions';
import '../../styles/fight.css';

/** Rounds from the start of the fight */
const LATEST = 20;

const CHOICES: readonly EndChoice[] = ['escaped', 'caught', 'open'];

export default function PursuitEnd({ fight, toFight, onClose }: { fight: Fight; toFight: boolean; onClose: () => void }) {
  const { dictionary, lang, full, portraits, busy, endPursuit, sheetMod } = fight;
  const t = dictionary.chase.end;
  const { track, holds } = full;
  const [chosen, setChosen] = useState<ReadonlyMap<string, EndChoice>>(new Map());
  const [reroll, setReroll] = useState(false);
  /** Rounds until someone gets there, where a DM role set it by hand */
  const [ownRounds, setRounds] = useState<ReadonlyMap<string, number>>(new Map());
  if (!track) return null;
  const quarry = full.combatants.filter((item) => track.pursuits.some((pursuit) => pursuit.quarry.includes(item.pid)));
  /** With what the way here already says */
  const choices = new Map([...quarry.flatMap((item): [string, EndChoice][] => (toFight && !track.runners.some((runner) => runner.pid === item.pid && runner.fate) ? [[item.pid, 'open']] : [])), ...chosen]);
  /** What was picked, or what the pursuit settled already */
  const outcomeOf = (pid: string): EndChoice | null => {
    const fate = choices.get(pid) ?? quarryFate(full, pid);
    return fate === 'escaped' || fate === 'caught' || fate === 'open' ? fate : null;
  };
  const statusOf = (pid: string) => dictionary.chase.status[track.runners.find((runner) => runner.pid === pid)?.fate ?? (holds.some((hold) => hold.target === pid) ? 'held' : 'running')];
  const list = (items: readonly { name: string }[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(items.map((item) => item.name));
  const fights = quarry.some((item) => outcomeOf(item.pid) === 'open');
  const fighters = fightersAfter(full, choices);
  const suggested = roundsLater(full, choices);
  const later = new Map(fighters.map((item) => [item.pid, ownRounds.get(item.pid) ?? suggested.get(item.pid) ?? 0]));
  const runners = fighters.filter((item) => track.runners.some((runner) => runner.pid === item.pid));
  const from = roundAfter(full, reroll);
  const nobodyThere = [...later.values()].every((rounds) => rounds > 0);
  const outside = full.combatants.filter((item) => !fighters.includes(item));
  const undecided = quarry.filter((item) => outcomeOf(item.pid) === null);
  const back = async () => {
    if (await endPursuit(returnToFight(full, choices, reroll ? (item) => rollInitiative(sheetMod(item) ?? item.initMod) : null, later))) onClose();
  };
  const finish = async () => {
    if (await endPursuit(chaseEnding(full, choices), 'end')) onClose();
  };
  return (
    <Dialog
      open
      size="lg"
      title={t.title}
      description={t.ask}
      closeLabel={dictionary.ui.close}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t.goOn}</Button>
          {fights ? (
            <Button variant="primary" disabled={busy !== null || nobodyThere} onClick={() => void back()}>
              {t.fight}
            </Button>
          ) : (
            <Button variant="primary" disabled={busy !== null} onClick={() => void finish()}>
              {t.pursuit}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <ul className="realm-surface realm-list-rule realm-picture-rows realm-count-rows">
          {quarry.map((item) => (
            <li key={item.pid}>
              <span className="realm-picture-rows__link">
                <CombatantAvatar combatant={item} portraits={portraits} size="sm" plain className="realm-fight-portrait" />
                <span className="min-w-0 flex-1">
                  <span className="realm-picture-rows__name">{item.name}</span>
                  <span className="realm-picture-rows__detail">{statusOf(item.pid)}</span>
                </span>
              </span>
              <SegmentedControl<EndChoice | null> className="realm-end-fates ms-auto" label={formatMessage(t.outcome, { name: item.name })} value={outcomeOf(item.pid)} options={CHOICES.map((value) => ({ value, label: t.fates[value] }))} onChange={(fate) => fate && setChosen((all) => new Map(all).set(item.pid, fate))} />
            </li>
          ))}
        </ul>
        {fights && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-sm font-semibold text-fg">{t.initiative}</span>
            <SegmentedControl label={t.initiative} value={reroll ? 'reroll' : 'keep'} options={[{ value: 'keep', label: t.keep }, { value: 'reroll', label: t.reroll }]} onChange={(value) => setReroll(value === 'reroll')} />
            {reroll && <span className="text-xs text-fg-secondary">{t.rerollHint}</span>}
          </div>
        )}
        {fights && runners.length > 1 && (
          <section className="space-y-2" aria-labelledby="pursuit-end-when">
            <h3 id="pursuit-end-when" className="realm-fight-heading">
              {t.when} <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
            </h3>
            <p className="text-xs text-fg-secondary">{t.whenHint}</p>
            <ul className="realm-surface realm-list-rule realm-picture-rows realm-count-rows">
              {runners.map((item) => (
                <li key={item.pid}>
                  <span className="realm-picture-rows__link">
                    <CombatantAvatar combatant={item} portraits={portraits} size="sm" plain className="realm-fight-portrait" />
                    <span className="realm-picture-rows__name min-w-0 flex-1">{item.name}</span>
                  </span>
                  <NumberStepper
                    className="ms-auto"
                    value={later.get(item.pid) ?? 0}
                    min={0}
                    max={LATEST}
                    onChange={(rounds) => setRounds((all) => new Map(all).set(item.pid, rounds))}
                    label={formatMessage(t.whenOf, { name: item.name })}
                    decreaseLabel={t.sooner}
                    increaseLabel={t.later}
                    format={(rounds) => (rounds === 0 ? t.atOnce : formatMessage(t.inRound, { round: from + rounds }))}
                  />
                </li>
              ))}
            </ul>
            {nobodyThere && <Alert tone="warning">{t.nobodyThere}</Alert>}
          </section>
        )}
        <div className="space-y-1 text-sm text-fg-secondary" role="status">
          {fights ? (
            <>
              <p>{formatMessage(t.inFight, { names: list(fighters) })}</p>
              {unopposed(fighters) && <Alert tone="warning">{t.unopposed}</Alert>}
              {outside.length > 0 && <p>{formatMessage(t.outside, { names: list(outside) })}</p>}
            </>
          ) : (
            <p>{t.over}</p>
          )}
          {!fights && undecided.length > 0 && <p>{formatMessage(t.undecided, { names: list(undecided) })}</p>}
        </div>
      </div>
    </Dialog>
  );
}
