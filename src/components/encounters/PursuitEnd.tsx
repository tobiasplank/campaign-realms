/**
 * Ending a pursuit by hand (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): DM roles say what became of whoever fled. Ending it is the
 * way out; "Back to the fight" stands there only once someone fights on, and
 * only those and the pursuers that still
 * ran go back.
 */
import { useState } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import { rollInitiative } from '../../lib/encounters/events';
import { chaseEnding, quarryFate, type EndChoice } from '../../lib/encounters/pursuitState';
import { fightersAfter, returnToFight, unopposed } from '../../lib/encounters/returnToFight';
import { formatMessage } from '../../lib/ui/format';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import SegmentedControl from '../base/SegmentedControl';
import CombatantAvatar from './CombatantAvatar';
import type { Fight } from './fightActions';
import '../../styles/fight.css';

const CHOICES: readonly EndChoice[] = ['escaped', 'caught', 'open'];

export default function PursuitEnd({ fight, onClose }: { fight: Fight; onClose: () => void }) {
  const { dictionary, lang, full, portraits, busy, send, end, sheetMod } = fight;
  const t = dictionary.chase.end;
  const { track, holds } = full;
  const [chosen, setChosen] = useState<ReadonlyMap<string, EndChoice>>(new Map());
  const [reroll, setReroll] = useState(false);
  if (!track) return null;
  const quarry = full.combatants.filter((item) => track.pursuits.some((pursuit) => pursuit.quarry.includes(item.pid)));
  /** What was picked, or what the pursuit settled already */
  const outcomeOf = (pid: string): EndChoice | null => {
    const fate = chosen.get(pid) ?? quarryFate(full, pid);
    return fate === 'escaped' || fate === 'caught' || fate === 'open' ? fate : null;
  };
  const statusOf = (pid: string) => dictionary.chase.status[track.runners.find((runner) => runner.pid === pid)?.fate ?? (holds.some((hold) => hold.target === pid) ? 'held' : 'running')];
  const list = (items: readonly { name: string }[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(items.map((item) => item.name));
  const fights = quarry.some((item) => outcomeOf(item.pid) === 'open');
  const fighters = fightersAfter(full, chosen);
  const outside = full.combatants.filter((item) => !fighters.includes(item));
  const undecided = quarry.filter((item) => outcomeOf(item.pid) === null);
  const back = async () => {
    const events = returnToFight(full, chosen, reroll ? (item) => rollInitiative(sheetMod(item) ?? item.initMod) : null);
    if (await send('chaseoff', events.map((event) => ({ scope: 'all' as const, event })))) onClose();
  };
  const finish = async () => {
    if (!(await send('chaseoff', [{ scope: 'all', event: chaseEnding(full, chosen) }]))) return;
    onClose();
    await end();
  };
  return (
    <Dialog
      open
      size="lg"
      title={t.title}
      description={t.ask}
      icon="flag"
      closeLabel={dictionary.ui.close}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.goOn}
          </Button>
          {fights ? (
            <Button variant="primary" icon="swords" disabled={busy !== null} onClick={() => void back()}>
              {t.fight}
            </Button>
          ) : (
            <Button variant="primary" icon="flag" disabled={busy !== null} onClick={() => void finish()}>
              {t.pursuit}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <ul className="space-y-2">
          {quarry.map((item) => (
            <li key={item.pid} className="realm-start-row">
              <CombatantAvatar combatant={item} portraits={portraits} size="sm" plain />
              <span className="min-w-24 flex-1">
                <strong className="block break-words text-fg">{item.name}</strong>
                <span className="block text-xs text-fg-secondary">{statusOf(item.pid)}</span>
              </span>
              <SegmentedControl<EndChoice | null> className="realm-start-row__choice" label={formatMessage(t.outcome, { name: item.name })} value={outcomeOf(item.pid)} options={CHOICES.map((value) => ({ value, label: t.fates[value] }))} onChange={(fate) => fate && setChosen((all) => new Map(all).set(item.pid, fate))} />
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
