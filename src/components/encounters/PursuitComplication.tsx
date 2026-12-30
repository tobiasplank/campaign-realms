/**
 * What gets in the way of the next round, before DM roles show it to
 * everyone (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, section
 * 5 and phase 4, release 2; house rule): take what the die brought, change
 * it, pick another, roll again, or leave the way free. The next round begins
 * with the answer.
 */
import { useState } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/chase';
import '../../i18n/parts/complications';
import '../../i18n/parts/fightStart';
import { damageText, wayName } from '../../lib/encounters/chaseLog';
import type { Complication } from '../../lib/encounters/complicationEvents';
import { complicationNumbers, drawnFor, entryText, openRound, rollTable, TABLE_DIE, tableOf } from '../../lib/encounters/complications';
import { localDice } from '../../lib/play/dice';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import ComplicationForm from './ComplicationForm';
import type { Fight } from './fightActions';
import { ACTION_LIST } from './actionPanel';
import SceneHead from './SceneHead';
import '../../styles/fight.css';

type Step = 'card' | 'pick' | 'change' | 'own';

export default function PursuitComplication({ fight, die: rolled, waits = false }: { fight: Fight; die: number; waits?: boolean }) {
  const { dictionary, lang, state, full, busy, send } = fight;
  const t = dictionary.chase.scene;
  const [step, setStep] = useState<Step>('card');
  const [die, setDie] = useState(rolled);
  const [entry, setEntry] = useState<Complication | null>(() => drawnFor(state, rolled));
  const { track } = state;
  if (!track?.surroundings) return null;

  const table = tableOf(track.surroundings, track.rules);
  const words = (item: Complication) => entryText(item, dictionary.complications.entries);
  const logTexts = { t: dictionary.chase.log, abilities: dictionary.rules.abilities, skills: dictionary.rules.skills };
  const waysText = (item: Complication) => new Intl.ListFormat(lang, { type: 'disjunction' }).format(item.ways.map((way) => formatMessage(t.way, { check: wayName(way, logTexts), dc: way.dc })));
  /** A die rolled in secret stays with the DM roles, whatever they make of it */
  const hidden = track.closing?.hidden === true;
  const begin = (chosen: Complication | null) => void send('turn', openRound(full, hidden ? undefined : die, chosen).map((event) => ({ scope: 'all', event })));
  const take = (item: Complication) => {
    setEntry(item);
    setStep('card');
  };
  const reroll = () => {
    const next = rollTable();
    setDie(next);
    setEntry(drawnFor(state, next));
  };
  const { dc, loss } = complicationNumbers(track.rules);

  const window =
    step === 'change' && entry ? (
      <ComplicationForm dictionary={dictionary} lang={lang} entry={entry} words={words(entry)} dc={dc} onApply={take} onClose={() => setStep('card')} />
    ) : step === 'own' ? (
      <ComplicationForm dictionary={dictionary} lang={lang} entry={{ text: '', affects: 'quarry', ways: [{ skill: 'acrobatics', dc }], loss }} words="" dc={dc} onApply={take} onClose={() => setStep('card')} />
    ) : step === 'pick' ? (
      <Dialog open title={t.pick} description={formatMessage(t.place, { place: dictionary.fightStart.setup.places[track.surroundings] })} closeLabel={dictionary.ui.close} onClose={() => setStep('card')}>
        <ul className={`${ACTION_LIST} mb-3`}>
          {table.map((item, index) => (
            <li key={item.id}>
              <button type="button" className="realm-picture-rows__link" aria-pressed={entry?.id === item.id} onClick={() => take(item)}>
                <span className="realm-picture-rows__lead">{index + 1}</span>
                <span className="flex min-w-0 flex-col">
                  <span className="realm-picture-rows__name">{words(item)}</span>
                  <span className="realm-picture-rows__detail">{waysText(item)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Dialog>
    ) : null;

  const round = state.round + 1;
  const fails = entry && [entry.loss > 0 ? formatMessage(t.lost, { distance: formatMeasure(entry.loss, 'foot', lang) }) : null, entry.damage ? damageText(entry.damage, dictionary) : null].filter((part): part is string => part !== null);
  /** What it does, each value changed in the same window */
  const rows = !entry
    ? []
    : [
        { name: t.affects, value: t.form.sides[entry.affects] },
        { name: t.ways, value: entry.ways.length > 0 ? waysText(entry) : t.noWays },
        ...(entry.ways.length > 0 ? [{ name: t.fails, value: fails && fails.length > 0 ? new Intl.ListFormat(lang, { type: 'conjunction' }).format(fails) : t.noLoss }] : []),
        ...(entry.veil ? [{ name: t.sight, value: t.veiled }] : []),
      ];
  const working = busy !== null;
  return (
    <section aria-labelledby="complication-card">
      <SceneHead id="complication-card" title={t.title} note={`${formatMessage(hidden ? t.dieHidden : t.die, { die: localDice(`d${TABLE_DIE}`, dictionary.characters.rolls), result: die })}. ${formatMessage(t.onlyYou, { round })}`} />
      <div className="space-y-3" aria-live="polite">
        <p className="break-words font-serif text-lg text-fg">{entry ? words(entry) : t.free}</p>
        {entry && (
          <ul className="realm-surface realm-list-rule">
            {rows.map(({ name, value }) => (
              <li key={name}>
                <button type="button" className="realm-chase-value" disabled={working} onClick={() => setStep('change')}>
                  <span className="text-fg-secondary">{name}</span>
                  <b>{value}</b>
                  <Icon name="pencil" className="shrink-0 text-accent" label={t.change} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="realm-chase-actions realm-chase-actions--links">
        <Button icon="rotate-ccw" disabled={working} onClick={reroll}>
          {t.reroll}
        </Button>
        <Button icon="list" disabled={working} onClick={() => setStep('pick')}>
          {t.pick}
        </Button>
        <Button icon="plus" disabled={working} onClick={() => setStep('own')}>
          {t.own}
        </Button>
      </div>
      <div className="realm-chase-actions">
        <Button variant="primary" busy={busy === 'turn'} disabled={working || waits} onClick={() => begin(entry)}>
          {entry ? t.show : dictionary.chase.closing.nextRound}
        </Button>
        {entry && (
          <Button disabled={working || waits} onClick={() => begin(null)}>
            {t.none}
          </Button>
        )}
      </div>
      {window}
    </section>
  );
}
