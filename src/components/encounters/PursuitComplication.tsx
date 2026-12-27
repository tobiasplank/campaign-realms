/**
 * What gets in the way of the next round, before DM roles show it to
 * everyone (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, section
 * 5 and phase 4, release 2; house rule): take what the die brought, change
 * it, pick another, roll again, or leave the way free. The next round begins
 * with the answer.
 */
import { useState } from 'react';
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
import Icon from '../base/Icon';
import ComplicationForm from './ComplicationForm';
import type { Fight } from './fightActions';
import SceneHead from './SceneHead';
import '../../styles/fight.css';

type Step = 'card' | 'pick' | 'change' | 'own';

export default function PursuitComplication({ fight, die: rolled }: { fight: Fight; die: number }) {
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

  if (step === 'change' && entry) return <ComplicationForm dictionary={dictionary} lang={lang} entry={entry} words={words(entry)} dc={dc} onApply={take} onClose={() => setStep('card')} />;
  if (step === 'own') return <ComplicationForm dictionary={dictionary} lang={lang} entry={{ text: '', affects: 'quarry', ways: [{ skill: 'acrobatics', dc }], loss }} words="" dc={dc} onApply={take} onClose={() => setStep('pick')} />;

  if (step === 'pick')
    return (
      <section className="rounded-xl border border-line-subtle bg-surface space-y-4 p-4" aria-labelledby="complication-pick">
        <SceneHead id="complication-pick" icon="list" title={t.pick} note={formatMessage(t.place, { place: dictionary.fightStart.setup.places[track.surroundings] })} />
        <ul className="grid gap-2">
          {table.map((item, index) => (
            <li key={item.id} className="grid">
              <button type="button" className="realm-action-card" aria-pressed={entry?.id === item.id} onClick={() => take(item)}>
                <span className="realm-action-card__icon font-serif font-semibold tabular-nums">{index + 1}</span>
                <span className="flex min-w-0 flex-col">
                  <span className="break-words font-serif text-base font-semibold text-heading">{words(item)}</span>
                  <span className="text-xs text-fg-secondary">{waysText(item)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" icon="plus" onClick={() => setStep('own')}>
            {t.own}
          </Button>
          <Button variant="ghost" onClick={() => setStep('card')}>
            {t.back}
          </Button>
        </div>
      </section>
    );

  const round = state.round + 1;
  const fails = entry && [entry.loss > 0 ? formatMessage(t.lost, { distance: formatMeasure(entry.loss, 'foot', lang) }) : null, entry.damage ? damageText(entry.damage, dictionary) : null].filter((part): part is string => part !== null);
  const working = busy !== null;
  return (
    <section className="rounded-xl border border-line-gold bg-surface space-y-4 p-4" aria-labelledby="complication-card">
      <SceneHead id="complication-card" icon="dices" title={t.title} note={formatMessage(t.onlyYou, { round })}>
        <p className="inline-flex items-center gap-2 rounded-lg border border-line-gold bg-surface-sunken px-3 py-1.5 text-sm font-semibold text-gold" aria-live="polite">
          <Icon name={hidden ? 'eye-off' : 'dices'} />
          {formatMessage(hidden ? t.dieHidden : t.die, { die: localDice(`d${TABLE_DIE}`, dictionary.characters.rolls), result: die })}
        </p>
      </SceneHead>
      <div className="rounded-lg border border-line-subtle bg-surface-sunken space-y-3 p-4" aria-live="polite">
        {entry ? (
          <>
            <p className="break-words font-serif text-lg font-semibold text-heading">{words(entry)}</p>
            <dl className="realm-chase-status grid gap-2 text-sm">
              <div>
                <dt className="text-fg-secondary">{t.affects}</dt>
                <dd className="text-fg">{t.affected[entry.affects]}</dd>
              </div>
              <div>
                <dt className="text-fg-secondary">{t.ways}</dt>
                <dd className="text-fg">{entry.ways.length > 0 ? waysText(entry) : t.noWays}</dd>
              </div>
              {entry.ways.length > 0 && (
                <div>
                  <dt className="text-fg-secondary">{t.fails}</dt>
                  <dd className="text-fg">{fails && fails.length > 0 ? new Intl.ListFormat(lang, { type: 'conjunction' }).format(fails) : t.noLoss}</dd>
                </div>
              )}
              {entry.veil && (
                <div>
                  <dt className="text-fg-secondary">{t.sight}</dt>
                  <dd className="text-fg">{t.veiled}</dd>
                </div>
              )}
            </dl>
          </>
        ) : (
          <p className="font-serif text-lg font-semibold text-heading">{t.free}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" icon={entry ? 'eye' : 'chevron-right'} busy={busy === 'turn'} disabled={working} onClick={() => begin(entry)}>
          {entry ? t.show : dictionary.chase.closing.nextRound}
        </Button>
        {entry && (
          <Button variant="secondary" icon="pencil" disabled={working} onClick={() => setStep('change')}>
            {t.change}
          </Button>
        )}
        <Button variant="secondary" icon="list" disabled={working} onClick={() => setStep('pick')}>
          {t.pick}
        </Button>
        <Button variant="secondary" icon="rotate-ccw" disabled={working} onClick={reroll}>
          {t.reroll}
        </Button>
        {entry && (
          <Button variant="ghost" disabled={working} onClick={() => begin(null)}>
            {t.none}
          </Button>
        )}
      </div>
    </section>
  );
}
