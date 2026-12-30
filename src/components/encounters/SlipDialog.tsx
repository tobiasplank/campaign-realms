/**
 * The attempt to escape at the end of a pursuit's round, for players (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): a window opens as soon as a DM role says their character
 * is out of sight, and stays open with the result. The player picks the
 * roll, the DM role's word is a suggestion.
 */
import { useEffect, useRef, useState } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import { slipMod, slipRolls } from '../../lib/encounters/escape';
import type { AttackMode } from '../../lib/encounters/events';
import { artPicturePath } from '../../lib/srd/pictureKinds';
import { useSrdPicture } from '../../lib/srd/useSrdPicture';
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
import styles from '../../styles/chase.late.css?url';

/** By address: it opens in fights without a pursuit too */
export { styles };

const MODES: readonly AttackMode[] = ['normal', 'advantage', 'disadvantage'];

export default function SlipDialog({ fight }: { fight: Fight }) {
  const { dictionary, state, busy, mine, bodyOf, say, send } = fight;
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

  // The pack with all endings, which every fight loads: asking for it tells nothing ([SEC-1])
  const painting = useSrdPicture('end', artPicturePath('event-escape'));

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
    return (
      <Dialog
        open
        title={outcome ? t.results[outcome] : say(t.title, { name: item.pid })}
        closeLabel={dictionary.ui.close}
        onClose={close}
        footer={
          outcome ? (
            <Button variant="primary" onClick={close}>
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
          {painting && outcome !== 'seen' && <img src={painting} alt="" className="realm-initiative-art realm-slip-art realm-art--brush" />}
          {outcome && entry.slip ? (
            <>
              <p className="realm-initiative-value" aria-hidden="true">
                {entry.slip.total}
              </p>
              <p className="sr-only">{formatMessage(t.total, { total: entry.slip.total })}</p>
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
              {chosen !== entry.mode && <p className="text-sm text-warning">{t.other}</p>}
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
        <ul className="realm-surface realm-list-rule">
          {waiting.map(({ pid }) => (
            <li key={pid} className="realm-chase-now">
              <Icon name="eye-off" className="shrink-0 text-gold" />
              <p>{say(t.title, { name: pid })}</p>
              <Button icon="dices" onClick={() => setShown(pid)}>
                {t.open}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
