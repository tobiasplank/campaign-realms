/**
 * Who gets how many Experience Points, with the way to the next level
 * (feedback of the session on 2026-12-29): picture, level and a bar per
 * character that moves while the amounts are typed, so a DM sees who lags
 * behind. Taking points away lets the bar shrink. Percentages and individual
 * amounts are typed right beside the bar they move.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import NumberField from '../../base/NumberField';
import ProgressBar from '../../base/ProgressBar';
import type { TranslationDictionary } from '../../../i18n/en';
import type { CardSummary } from '../../../lib/campaign/characterCards';
import { ADVANCEMENT_LIMITS, clampXp } from '../../../lib/campaign/advancements';
import type { SplitMode } from '../../../lib/campaign/distribution';
import { xpChange } from '../../../lib/rules/srd521/advancement';
import { pulse } from '../../../lib/ui/fly';
import { formatMessage } from '../../../lib/ui/format';
import ShareRow from './ShareRow';
import { Change, signedNumber, type Recipient } from './shared';
import '../../../styles/play.css';
import styles from '../../../styles/shares.late.css?url';

/** Loaded with the view (`later`) */
export { styles };

interface XpSharesProps {
  recipients: readonly Recipient[];
  cards: ReadonlyMap<string, CardSummary>;
  /** Points now; null where they can't be read */
  standingOf: (id: string) => number | null;
  /** What each one gets, below zero when it is taken away */
  shares: Readonly<Record<string, number>>;
  mode: SplitMode;
  percents: Readonly<Record<string, number | null>>;
  onPercents: (percents: Record<string, number | null>) => void;
  individual: Readonly<Record<string, number | null>>;
  onIndividual: (individual: Record<string, number | null>) => void;
  /** What can't be split */
  remainder: string | null;
  t: TranslationDictionary['distribution'];
  lang: string;
}

export default function XpShares({ recipients, cards, standingOf, shares, mode, percents, onPercents, individual, onIndividual, remainder, t, lang }: XpSharesProps) {
  const fieldOf = ({ key, name }: Recipient): ReactNode =>
    mode === 'percent' ? (
      <NumberField label={formatMessage(t.xpBar.percentFor, { name })} hideLabel value={percents[key] ?? null} onChange={(value) => onPercents({ ...percents, [key]: value })} min={0} max={100} optional unit="%" className="w-28" />
    ) : mode === 'individual' ? (
      <NumberField label={formatMessage(t.xpBar.amountFor, { name })} hideLabel value={individual[key] ?? null} onChange={(value) => onIndividual({ ...individual, [key]: value })} min={0} max={ADVANCEMENT_LIMITS.xp} optional unit={t.xpShort} className="w-32" />
    ) : null;

  return (
    <div className="space-y-2">
      <ul className="realm-surface realm-list-rule">
        {recipients.map((recipient) => (
          <XpShare key={recipient.key} recipient={recipient} card={cards.get(recipient.key)} before={standingOf(recipient.key)} amount={shares[recipient.key] ?? 0} field={fieldOf(recipient)} t={t} lang={lang} />
        ))}
      </ul>
      {remainder && <p className="text-xs text-fg-secondary">{remainder}</p>}
    </div>
  );
}

interface XpShareProps {
  recipient: Recipient;
  card: CardSummary | undefined;
  before: number | null;
  amount: number;
  field: ReactNode;
  t: TranslationDictionary['distribution'];
  lang: string;
}

function XpShare({ recipient, card, before, amount, field, t, lang }: XpShareProps) {
  const number = (value: number) => value.toLocaleString(lang);
  // What really goes: nobody falls below zero
  const real = before === null ? amount : clampXp(before + amount) - before;
  const signed = signedNumber(real, lang);
  const after = before === null ? null : clampXp(before + amount);
  const change = before !== null && after !== null && card ? xpChange(before, after, card.level) : null;
  const tone = amount < 0 ? 'realm-loss' : 'realm-gain';
  const total = after === null ? '' : formatMessage(t.xpAmount, { xp: number(after) });
  const reached = change !== null && change.reached !== null ? formatMessage(t.xpBar.reached, { level: change.reached }) : null;
  const way =
    change === null
      ? null
      : change.below
        ? formatMessage(t.xpBar.below, { level: card?.level ?? change.level })
        : change.missing !== null
          ? formatMessage(t.xpBar.missing, { xp: number(change.missing), level: change.level + 1 })
          : change.reached === null
            ? formatMessage(t.xpBar.highest, { level: change.level })
            : null;
  // Reaching a level is worth a look at who does
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (reached) pulse(mark.current?.closest('li')?.querySelector('[data-face]') ?? null);
  }, [reached]);
  const spoken = change === null ? t.xpBar.unknown : [total, reached, way].filter(Boolean).join(' · ');
  return (
    <ShareRow
      spoken={spoken}
      recipient={recipient}
      picture={card}
      about={card && <span className="text-xs text-fg-secondary">{formatMessage(t.xpBar.level, { level: card.level })}</span>}
      end={field ?? (real !== 0 && <span className={`realm-num whitespace-nowrap text-lg font-semibold ${tone}`}>{signed}</span>)}
    >
      {change === null || before === null || after === null ? (
        <p className="text-xs text-fg-secondary">{t.xpBar.unknown}</p>
      ) : (
        <>
          <ProgressBar label={`${t.xp}: ${recipient.name}`} value={change.after} before={change.before} max={1} valueText={spoken} />
          <p className="text-xs text-fg-secondary">
            {real === 0 ? formatMessage(t.xpBar.same, { xp: number(before) }) : <Change text={t.xpBar.change} before={number(before)} after={number(after)} />}
            {field && real !== 0 && <span className={`ml-2 font-semibold ${tone}`}>{signed}</span>}
          </p>
          {reached ? (
            <p>
              <span ref={mark} className="realm-chosen inline-block pb-1 text-xs font-bold text-gold">
                {reached}
              </span>
            </p>
          ) : (
            way && <p className="text-xs text-fg-secondary">{way}</p>
          )}
        </>
      )}
    </ShareRow>
  );
}
