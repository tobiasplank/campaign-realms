/**
 * What the rest brings an own character: after a Short Rest the player takes
 * their Hit Point Dice one at a time, after a Long Rest hit points, slots and
 * uses come back. The sheet takes the rest over by itself (RecoveryLink.tsx);
 * this shows it and rolls.
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import CharacterAvatar from '../character/CharacterAvatar';
import type { OwnPlay } from '../encounters/CharacterLink';
import { RollStreamProvider } from '../play/RollStream';
import { useOwnRoller } from '../play/useOwnRoller';
import type { LinkedCharacter } from '../campaign/workspace/linkedCharacter';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/campaign';
import '../../i18n/parts/rollStream';
import '../../i18n/parts/characters';
import '../../i18n/parts/rests';
import { restOfLength } from '../../lib/calendar/time';
import { characterPath } from '../../lib/characters/paths';
import type { Identity } from '../../lib/crypto/identity';
import { localDice } from '../../lib/play/dice';
import { currentHp, spendHitDice, spentHitDice } from '../../lib/play/state';
import type { RestGains } from '../../lib/rests/gains';
import type { OpenRest } from '../../lib/rests/openRest';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import { restSwapSlots } from '../../lib/rules/srd521/restChoices';
import { endRestDice } from '../../lib/rests/take';
import { restFor } from '../../lib/rests/texts';
import { localize } from '../../lib/srd/content';
import { formatMessage } from '../../lib/ui/format';
import HitPointRise from './HitPointRise';
import type { Recovery } from './RecoveryLink';
import type { RestPerson } from './useRestPeople';

interface RestRecoveryProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  identity: Identity;
  rest: OpenRest;
  character: { id: string; publicId: string };
  person: RestPerson | undefined;
  gains: RestGains | null;
  /** undefined until the sheet holds the rest */
  recovery: Recovery | undefined;
  /** The sheet is the page this stands on */
  onSheet: boolean;
  onDone: () => void;
}

export default function RestRecovery(props: RestRecoveryProps) {
  const { lang, campaignId, identity, character, person, gains, rest, recovery, onSheet, onDone } = props;
  const dictionary = getTranslations(lang);
  const t = dictionary.rests;
  const name = person?.card?.name ?? t.unnamed;
  const kind = gains && restFor(gains, rest.plan.minutes);
  /** Without its gains the length alone tells */
  const length = kind ?? restOfLength(rest.plan.minutes);
  const title = gains && !kind ? formatMessage(t.after.none, { character: name }) : length === 'long' ? t.after.long : t.after.short;
  const { linked = null, play = null } = recovery ?? {};
  const holds = play !== null && play.state.groupRest?.id === rest.id;
  const dice = holds && play.state.groupRest?.dice === true;
  const slots = useMemo(() => (linked && length ? restSwapSlots(resolveBuild(linked.derived.build, linked.derived.content), linked.derived.content, length) : []), [linked, length]);
  const chooses = holds && play.state.restWindow?.rest === length && slots.length > 0;
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div className="flex items-center gap-4">
        <span className="realm-rest-face">
          <CharacterAvatar portrait={person?.card?.portrait ?? null} art={person?.card?.art} size="lg" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-serif text-2xl font-medium leading-tight text-heading">{title}</h3>
          {!(gains && !kind) && <p className="text-sm text-fg-secondary">{name}</p>}
        </div>
      </div>
      {gains && !kind && <p className="text-sm text-fg-secondary">{t.after.noneHint}</p>}
      {kind === 'long' && gains && <LongRestGains gains={gains} lang={lang} t={t} />}
      {dice && linked && (
        <RollStreamProvider campaignId={campaignId} identity={identity} characterName={name} labels={dictionary.rollStream}>
          <HitDice {...props} name={name} play={play} linked={linked} />
        </RollStreamProvider>
      )}
      {!holds && (kind !== null || !gains) && <p className="text-center text-sm text-fg-secondary">{recovery && !play ? t.after.sheetOnly : t.after.waiting}</p>}
      {chooses && (
        <p className="flex items-start gap-2 text-sm text-fg-secondary">
          <Icon name="info" className="mt-0.5 shrink-0 text-gold" />
          {slots.some(({ slot }) => slot.kind === 'spell') ? t.after.choose : t.after.chooseOther}
        </p>
      )}
      {!dice && (
        <div className="flex flex-col items-center gap-1">
          <Button variant="primary" className="w-full max-w-80" onClick={onDone}>
            {t.after.done}
          </Button>
          {chooses && !onSheet && (
            <a className="realm-btn realm-btn--ghost realm-btn--md" href={characterPath(character.publicId)}>
              {t.after.toSheet}
            </a>
          )}
        </div>
      )}
    </div>
  );
}

function LongRestGains({ gains, lang, t }: { gains: RestGains; lang: string; t: ReturnType<typeof getTranslations>['rests'] }) {
  const { hp, slots, dice, uses } = gains.long;
  const rows = [
    ...(slots > 0 ? [{ label: t.after.slots, count: slots }] : []),
    ...(dice.length > 0 ? [{ label: t.after.dice, count: dice.reduce((sum, { count }) => sum + count, 0) }] : []),
    ...uses.map((name) => ({ label: localize(name, lang, ['en']), count: null })),
  ];
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <HitPointRise from={gains.now} to={Math.min(gains.max, gains.now + hp)} max={gains.max} rising t={t} />
        </div>
        {hp > 0 && <b className="realm-rest-plus font-serif">+{hp}</b>}
      </div>
      {rows.length > 0 && (
        <ul className="realm-surface realm-list-rule px-4">
          {rows.map(({ label, count }, index) => (
            <li key={`${label}-${index}`} className="realm-rest-back" style={{ animationDelay: `${900 + index * 260}ms` }}>
              <span>{label}</span>
              {count === null ? <Icon name="check" className="text-success" /> : <b className="text-success">+{count}</b>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HitDice({ lang, userId, play, linked, name, onDone }: RestRecoveryProps & { play: OwnPlay; linked: LinkedCharacter; name: string }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.rests.after;
  const labels = dictionary.characters.rolls;
  const { state, limits, update } = play;
  const { roller } = useOwnRoller({ userId, name, lang, dictionary, sheet: linked.derived.sheet, state, limits, update, writable: true });
  const [last, setLast] = useState<{ from: number; text: string } | null>(null);
  const hp = currentHp(state, limits);
  const dice = useMemo(() => limits.hitDice.map((group) => ({ ...group, left: group.count - spentHitDice(state, group.die) })), [limits.hitDice, state]);
  const usable = dice.filter(({ left }) => left > 0);
  const canRoll = usable.length > 0 && hp < limits.maxHp;
  const bonus = limits.conModifier === 0 ? '' : limits.conModifier > 0 ? ` + ${limits.conModifier}` : ` - ${-limits.conModifier}`;
  const take = (die: number) => {
    const local = localDice(`d${die}`, labels);
    const entry = roller.formula('hit-die', formatMessage(dictionary.characters.play.hitDieLabel, { die: local }), `1d${die}`);
    const spent = entry && spendHitDice(state, limits, die, entry.dice);
    if (!entry || !spent) return;
    const now = currentHp(spent.state, limits);
    const count = now - hp;
    const texts = now >= limits.maxHp ? t.rolledFull : t.rolled;
    setLast({ from: hp, text: formatMessage(count === 1 ? texts.one : texts.other, { dice: `${localDice(`1d${die}`, labels)}${bonus}`, total: spent.healed, count }) });
    update(spent.state);
  };
  return (
    <div className="space-y-4">
      <HitPointRise key={hp} from={last?.from ?? hp} to={hp} max={limits.maxHp} rising={last !== null} t={dictionary.rests} />
      <p className="min-h-6 text-sm text-fg-secondary" aria-live="polite">
        {last ? last.text : usable.length === 0 ? t.noDice : hp >= limits.maxHp ? t.full : usable.map(({ die, left }) => formatMessage(left === 1 ? t.diceLeft.one : t.diceLeft.other, { count: left, dice: `${localDice(`1d${die}`, labels)}${bonus}` })).join(' ')}
      </p>
      <div className="realm-rest-dice">
        {dice.flatMap(({ die, count, left }) =>
          Array.from({ length: count }, (_, index) => (
            <button key={`${die}-${index}`} type="button" className="realm-surface realm-rest-hit-die font-serif" disabled={index >= left || !canRoll} aria-label={formatMessage(dictionary.characters.play.hitDieLabel, { die: localDice(`d${die}`, labels) })} onClick={() => take(die)}>
              {localDice(`d${die}`, labels)}
            </button>
          )),
        )}
      </div>
      <div className="flex flex-col items-center gap-1">
          {canRoll && (
            <Button variant="primary" className="w-full max-w-80" onClick={() => take(usable[0].die)}>
              {t.roll}
            </Button>
          )}
          <Button
            variant={canRoll ? 'ghost' : 'primary'}
            className={canRoll ? undefined : 'w-full max-w-80'}
            onClick={() => {
              update((now) => endRestDice(now));
              onDone();
            }}
          >
            {canRoll ? t.enough : t.done}
          </Button>
      </div>
    </div>
  );
}
