/**
 * The save against Grapple and Shove (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4; SRD 5.2.1): players get a window as soon as someone grabs their
 * character, it stays open with the result; DM roles may roll for a player
 * who is away. Creatures save by themselves (useFightAutomation.ts).
 */
import { useEffect, useState } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/chase';
import type { GrabAbility } from '../../lib/encounters/events';
import { betterAbility, grabMods, GRAB_ABILITIES, grabSave } from '../../lib/encounters/grabbing';
import type { GrabRecord } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import { signed } from './actionTexts';
import type { Fight } from './fightActions';
import { combatantOf } from './useFight';
import '../../styles/fight.css';

export default function GrabSaves({ fight }: { fight: Fight }) {
  const { dictionary, state, isDm, busy, mine, nameOf, ownInFight, pcSaves, exhaustionNow, send } = fight;
  const t = dictionary.chase.grab;
  const abilities = dictionary.rules.abilities;
  const pending = state.grabs.filter((grab) => {
    const target = combatantOf(state, grab.target);
    return grab.outcome === 'pending' && target?.kind === 'pc' && (isDm || mine(target));
  });
  const asked = isDm ? undefined : pending[0];
  /** The grab the window shows, also after its save */
  const [shown, setShown] = useState<number | null>(null);
  const [ability, setAbility] = useState<GrabAbility | null>(null);
  const seq = asked?.seq;
  useEffect(() => {
    if (seq === undefined) return;
    setShown(seq);
    setAbility(null);
  }, [seq]);

  const modsOf = (grab: GrabRecord) => {
    const target = combatantOf(state, grab.target);
    return grabMods(target?.characterId ? pcSaves.get(target.characterId) : undefined, target ? exhaustionNow(target) : 0);
  };
  const roll = (grab: GrabRecord, chosen: GrabAbility) => void send(`grabsave:${grab.seq}`, [{ scope: 'all', event: grabSave(grab, chosen, modsOf(grab)) }]);

  const open = state.grabs.find((grab) => grab.seq === shown && grab.outcome !== 'void');
  const window = () => {
    if (!open) return null;
    const mods = modsOf(open);
    const chosen = ability ?? betterAbility(mods);
    const values = { actor: nameOf(open.pid), target: nameOf(open.target), dc: open.dc };
    const done = open.outcome === 'success' || open.outcome === 'resisted' ? open.outcome : null;
    const symbol = dictionary.characters.rolls.dieSymbol;
    return (
      <Dialog
        open
        title={formatMessage(ownInFight.length > 1 ? (open.way === 'hold' ? t.asked : t.askedShove) : t.titles[open.way], values)}
        icon="handshake"
        closeLabel={dictionary.ui.close}
        onClose={() => setShown(null)}
        footer={
          done ? (
            <Button variant="secondary" onClick={() => setShown(null)}>
              {dictionary.ui.close}
            </Button>
          ) : (
            <Button variant="primary" icon="dices" busy={busy === `grabsave:${open.seq}`} disabled={busy !== null} onClick={() => roll(open, chosen)}>
              {t.roll}
            </Button>
          )
        }
      >
        <div className="space-y-4 text-center" aria-live="polite">
          <div key={done ? 'rolled' : 'open'} className="realm-initiative-die mx-auto" data-rolled={done ? 'true' : undefined} aria-hidden="true">
            <b>{done ? open.save?.natural : '?'}</b>
            <span>{open.mode === 'normal' ? `${symbol}20` : `2${symbol}20`}</span>
          </div>
          {done ? (
            <>
              <p className="font-serif text-2xl font-semibold text-heading">{t.resultTitle[done][open.way]}</p>
              <p className="text-sm text-fg-secondary">{formatMessage(t.resultText, { total: open.save?.total ?? 0, dc: open.dc })}</p>
              {done === 'success' && open.way === 'hold' && <p className="text-sm text-warning">{t.heldHint}</p>}
            </>
          ) : (
            <>
              <p className="text-sm text-fg-secondary">
                {formatMessage(t.ask[open.way], values)}
                {open.mode === 'advantage' && ` ${t.advantage}`}
              </p>
              <div className="flex justify-center">
                <SegmentedControl label={t.ability} value={chosen} options={GRAB_ABILITIES.map((value) => ({ value, label: formatMessage(t.abilityMod, { ability: abilities[value], mod: signed(mods[value]) }) }))} onChange={setAbility} />
              </div>
            </>
          )}
        </div>
      </Dialog>
    );
  };

  return (
    <>
      {window()}
      {pending.length > 0 && (
        <ul className="space-y-2">
          {pending.map((grab) => (
            <li key={grab.seq} className="flex flex-wrap items-center gap-3 rounded-lg border border-line-gold bg-surface-sunken p-3">
              <Icon name="handshake" className="shrink-0 text-gold" />
              <p className="min-w-40 flex-1 text-sm text-fg">{formatMessage(grab.way === 'hold' ? t.asked : t.askedShove, { actor: nameOf(grab.pid), target: nameOf(grab.target) })}</p>
              {isDm ? (
                <Button size="sm" variant="secondary" icon="dices" busy={busy === `grabsave:${grab.seq}`} disabled={busy !== null} onClick={() => roll(grab, betterAbility(modsOf(grab)))}>
                  {formatMessage(t.rollFor, { name: nameOf(grab.target) })}
                </Button>
              ) : (
                <Button size="sm" variant="primary" icon="dices" onClick={() => setShown(grab.seq)}>
                  {t.open}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
