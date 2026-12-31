/**
 * XP bar on the character page (step L6, plan section 4.2): the total on its
 * way to the next level, so stroke and numbers count the same. Says so once
 * the character has reached the next level, matching the Level up button.
 *
 * In a campaign the total comes from the DM's ledger (read-only for players,
 * DM roles set it here); outside one the player keeps it in the play state.
 * A click on an editable bar opens a small number field.
 */
import { useState, type CSSProperties } from 'react';
import Button from '../base/Button';
import NumberField from '../base/NumberField';
import type { TranslationDictionary } from '../../i18n/en';
import type { Locale } from '../../i18n';
import { MAX_LEVEL } from '../../lib/rules/srd521/validate';
import { levelForXp, xpForLevel } from '../../lib/rules/srd521/advancement';
import { PLAY_XP_MAX } from '../../lib/play/state';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/play.css';

interface XpBarProps {
  xp: number;
  /** Level of the sheet */
  level: number;
  /** Set for the player's own XP outside a campaign and for DM roles in one */
  onChange?: (xp: number) => void;
  labels: TranslationDictionary['advancement']['bar'];
  lang: Locale;
}

export default function XpBar({ xp, level, onChange, labels, lang }: XpBarProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<number | null>(xp);
  const number = (value: number) => value.toLocaleString(lang);

  if (editing && onChange) {
    const save = () => {
      if (draft !== null) onChange(draft);
      setEditing(false);
    };
    return (
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <NumberField label={labels.field} value={draft} onChange={setDraft} min={0} max={PLAY_XP_MAX} className="w-40" />
        <Button type="submit" variant="primary" size="sm" disabled={draft === null}>
          {labels.save}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
          {labels.cancel}
        </Button>
      </form>
    );
  }

  const atMax = level >= MAX_LEVEL;
  const next = atMax ? null : xpForLevel(level + 1);
  const reached = Math.max(level, levelForXp(xp));
  const amount = next === null ? formatMessage(labels.total, { xp: number(xp) }) : formatMessage(labels.progress, { xp: number(xp), next: number(next) });
  const share = next === null ? 100 : Math.min(100, Math.round((xp / next) * 1000) / 10);
  const bar = (
    <span className="block w-full">
      <span className="flex items-baseline justify-between gap-3 text-xs">
        <span>{reached > level ? formatMessage(labels.reached, { level: reached }) : labels.short}</span>
        <span className="font-semibold lining-nums">{amount}</span>
      </span>
      <span className="realm-xp-stroke" role="progressbar" aria-label={labels.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share)} aria-valuetext={amount} style={{ '--xp': `${share}%` } as CSSProperties} />
    </span>
  );
  if (!onChange) return bar;
  return (
    <button
      type="button"
      className="block w-full text-left rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-strong"
      title={labels.edit}
      aria-label={labels.edit}
      onClick={() => {
        setDraft(xp);
        setEditing(true);
      }}
    >
      {bar}
    </button>
  );
}
