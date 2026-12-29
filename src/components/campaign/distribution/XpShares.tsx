/**
 * Who gets how many Experience Points, with the way to the next level
 * (feedback of the session on 2026-12-29): picture, level and a bar per
 * character that moves while the amounts are typed, so a DM sees who lags
 * behind. Taking points away lets the bar shrink. Percentages and individual
 * amounts are typed right beside the bar they move.
 */
import type { ReactNode } from 'react';
import Icon from '../../base/Icon';
import NumberField from '../../base/NumberField';
import ProgressBar from '../../base/ProgressBar';
import CharacterAvatar from '../../character/CharacterAvatar';
import type { TranslationDictionary } from '../../../i18n/en';
import type { CardSummary } from '../../../lib/campaign/characterCards';
import { ADVANCEMENT_LIMITS, clampXp } from '../../../lib/campaign/advancements';
import type { SplitMode } from '../../../lib/campaign/distribution';
import { xpChange } from '../../../lib/rules/srd521/advancement';
import { formatMessage } from '../../../lib/ui/format';
import type { Recipient } from './shared';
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
      <ul className="grid gap-3 xl:grid-cols-2">
        {recipients.map((recipient) => (
          <li key={recipient.key} className="rounded-xl border border-line-subtle bg-surface p-3">
            <XpShare recipient={recipient} card={cards.get(recipient.key)} before={standingOf(recipient.key)} amount={shares[recipient.key] ?? 0} field={fieldOf(recipient)} t={t} lang={lang} />
          </li>
        ))}
      </ul>
      {remainder && <p className="text-2xs text-fg-muted">{remainder}</p>}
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
  const signed = amount.toLocaleString(lang, { signDisplay: 'exceptZero' });
  const after = before === null ? null : clampXp(before + amount);
  const change = before !== null && after !== null && card ? xpChange(before, after, card.level) : null;
  const tone = amount < 0 ? 'text-danger' : 'text-gold';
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
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2">
      <CharacterAvatar portrait={card?.portrait ?? null} art={card?.art} />
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="break-words text-sm font-semibold text-fg">{recipient.name}</span>
        {card && <span className="text-2xs text-fg-muted">{formatMessage(t.xpBar.level, { level: card.level })}</span>}
        {reached && (
          <span className="inline-flex items-center gap-1 text-2xs font-semibold text-gold">
            <Icon name="sparkles" />
            {reached}
          </span>
        )}
      </p>
      {field ?? (amount !== 0 && <span className={`whitespace-nowrap text-sm font-semibold ${tone}`}>{formatMessage(t.xpAmount, { xp: signed })}</span>)}
      <div className="col-span-3 space-y-1">
        {change === null || before === null || after === null ? (
          <p className="text-2xs text-fg-muted">{t.xpBar.unknown}</p>
        ) : (
          <>
            <ProgressBar label={`${t.xp}: ${recipient.name}`} value={change.after} before={change.before} max={1} valueText={[total, reached, way].filter(Boolean).join(' · ')} />
            <div className="flex flex-wrap justify-between gap-x-4 text-2xs text-fg-muted" aria-live="polite">
              {amount === 0 ? (
                <span>{formatMessage(t.xpBar.same, { xp: number(before) })}</span>
              ) : (
                <span>
                  {number(before)} <span className={`font-semibold ${tone}`}>{signed}</span> = <span className="font-semibold text-fg">{total}</span>
                </span>
              )}
              {way && <span>{way}</span>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
