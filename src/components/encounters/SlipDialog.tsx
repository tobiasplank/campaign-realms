/**
 * The attempt to escape at the end of a pursuit's round, for players (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): a window opens as soon as a DM role says their character
 * is out of sight, and stays open with the result. The player picks the
 * roll, the DM role's word is a suggestion.
 */
import { useEffect, useRef, useState } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/chase';
import { slipMod, slipRolls } from '../../lib/encounters/escape';
import type { AttackMode } from '../../lib/encounters/events';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import { signed } from './actionTexts';
import type { Fight } from './fightActions';
import { combatantOf } from './useFight';
import '../../styles/fight.css';

const MODES: readonly AttackMode[] = ['normal', 'advantage', 'disadvantage'];

export default function SlipDialog({ fight }: { fight: Fight }) {
  const { dictionary, state, busy, mine, bodyOf, ownInFight, nameOf, send } = fight;
  const t = dictionary.chase.slip;
  const closing = state.track?.closing ?? null;
  const own = (closing?.tries ?? []).filter((entry) => {
    const item = combatantOf(state, entry.pid);
    return !!item && mine(item);
  });
  const waiting = own.filter((entry) => entry.outcome === 'open');
  /** The character the window is about, also after its roll */
  const [shown, setShown] = useState<string | null>(null);
  const [mode, setMode] = useState<AttackMode | null>(null);
  const asked = waiting[0]?.pid;
  const answered = own.some((entry) => entry.pid === shown && entry.outcome !== 'open');
  useEffect(() => {
    if (asked === undefined) return;
    // The result of one character stays until it is closed, then the next one is asked
    setShown((now) => (now !== null && answered ? now : asked));
    setMode(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens once for each question
  }, [asked]);

  // The next round began before the roll: the window goes, so a word says why
  const open = useRef(false);
  const running = closing !== null;
  useEffect(() => {
    if (!running && open.current) showToast(t.lapsed, 'info');
    open.current = waiting.length > 0;
  }, [running, waiting.length, t]);

  const entry = own.find((item) => item.pid === shown);
  const item = entry && combatantOf(state, entry.pid);
  const close = () => {
    setMode(null);
    setShown(answered && asked !== undefined && asked !== shown ? asked : null);
  };

  const window = () => {
    if (!closing || !entry || !item) return null;
    const chosen = mode ?? entry.mode;
    const mod = slipMod(state, item, bodyOf);
    const outcome = entry.outcome === 'open' ? null : entry.outcome;
    const symbol = dictionary.characters.rolls.dieSymbol;
    const rolled = entry.slip?.mode ?? chosen;
    return (
      <Dialog
        open
        title={ownInFight.length > 1 ? formatMessage(t.titleOf, { name: item.name }) : t.title}
        icon="eye-off"
        closeLabel={dictionary.ui.close}
        onClose={close}
        footer={
          outcome ? (
            <Button variant="secondary" onClick={close}>
              {dictionary.ui.close}
            </Button>
          ) : (
            <Button variant="primary" icon="dices" busy={busy === `slip:${entry.pid}`} disabled={busy !== null} onClick={() => void send(`slip:${entry.pid}`, [{ scope: 'all', event: { t: 'slip', round: closing.round, rolls: slipRolls([{ pid: entry.pid, mod }], chosen) } }])}>
              {t.roll}
            </Button>
          )
        }
      >
        <div className="space-y-4 text-center" aria-live="polite">
          <div key={outcome ? 'rolled' : 'open'} className="realm-initiative-die mx-auto" data-rolled={outcome ? 'true' : undefined} aria-hidden="true">
            <b>{entry.slip ? entry.slip.natural : '?'}</b>
            <span>{rolled === 'normal' ? `${symbol}20` : `2${symbol}20`}</span>
          </div>
          {outcome && entry.slip ? (
            <>
              <p className="font-serif text-2xl font-semibold text-heading">{t.results[outcome]}</p>
              <p className="text-sm text-fg-secondary">{formatMessage(t.total, { total: entry.slip.total })}</p>
            </>
          ) : (
            <>
              <p className="text-sm text-fg-secondary">
                {formatMessage(t.ask[entry.mode], { mod: signed(mod) })}
                {entry.reason && ` ${formatMessage(t.reason, { reason: dictionary.chase.closing.reasons[entry.reason] })}`}
              </p>
              <div className="flex justify-center">
                <SegmentedControl label={t.mode} value={chosen} options={MODES.map((value) => ({ value, label: dictionary.chase.closing.modes[value] }))} onChange={setMode} />
              </div>
              {chosen !== entry.mode && <p className="text-xs text-warning">{t.other}</p>}
            </>
          )}
        </div>
      </Dialog>
    );
  };

  return (
    <>
      {window()}
      {waiting.length > 0 && (
        <ul className="space-y-2">
          {waiting.map(({ pid }) => (
            <li key={pid} className="flex flex-wrap items-center gap-3 rounded-lg border border-line-gold bg-surface-sunken p-3">
              <Icon name="eye-off" className="shrink-0 text-gold" />
              <p className="min-w-40 flex-1 text-sm text-fg">{formatMessage(t.titleOf, { name: nameOf(pid) })}</p>
              <Button size="sm" variant="primary" icon="dices" onClick={() => setShown(pid)}>
                {t.open}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
