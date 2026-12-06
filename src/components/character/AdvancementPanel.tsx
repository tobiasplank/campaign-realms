/**
 * Experience on the character page (step L5): the character's XP or the
 * level the DM granted, and, when the campaign lets players, a form for the
 * player's own entries with the ones still waiting for the DM.
 */
import { useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import NumberField from '../base/NumberField';
import NumberStepper from '../base/NumberStepper';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import type { Locale } from '../../i18n';
import { ADVANCEMENT_LIMITS } from '../../lib/campaign/advancements';
import type { CampaignCharacterRules } from '../../lib/campaign/rules';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { AdvancementState } from '../play/useAdvancement';

interface AdvancementPanelProps {
  state: AdvancementState;
  rules: Pick<CampaignCharacterRules, 'advancement' | 'playerAdvancement'>;
  /** Level of the sheet */
  level: number;
  dictionary: TranslationDictionary;
  lang: Locale;
}

export default function AdvancementPanel({ state, rules, level, dictionary, lang }: AdvancementPanelProps) {
  const t = dictionary.advancement;
  const p = t.player;
  const isXp = rules.advancement === 'xp';
  const [amount, setAmount] = useState<number | null>(null);
  const [askLevel, setAskLevel] = useState(Math.min(20, level + 1));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  if (rules.advancement === 'free') return null;
  if (state.failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  const value = state.value;
  if (!value) return null;

  const canSend = rules.playerAdvancement !== 'none';
  const submit = async () => {
    const entry = isXp ? amount : askLevel;
    if (entry === null || entry <= 0) return;
    setBusy(true);
    try {
      await state.send(isXp ? 'xp' : 'level', entry, reason);
      setAmount(null);
      setReason('');
      showToast(p.sent);
    } catch (err) {
      console.error('[advancement] Sending failed:', err);
      showToast(p.sendFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  // Trusted XP entries already count; only the others wait
  const waiting = value.pending.filter((entry) => !(isXp && rules.playerAdvancement === 'trusted' && entry.request.kind === 'xp'));

  return (
    <section className="p-5 rounded-xl border border-line bg-surface space-y-3">
      <h2 className="font-serif font-bold text-heading">{p.heading}</h2>
      {isXp ? (
        <p className="text-sm text-fg">{formatMessage(p.xpTotal, { xp: value.standing.xp.toLocaleString(lang) })}</p>
      ) : (
        <p className="text-sm text-fg-secondary">{value.standing.level ? formatMessage(p.grantedLevel, { level: value.standing.level }) : p.noGrant}</p>
      )}
      {canSend && (
        <div className="space-y-3 border-t border-line-subtle pt-3">
          {isXp ? (
            <NumberField label={p.formXp} value={amount} onChange={setAmount} min={1} max={ADVANCEMENT_LIMITS.xp} optional />
          ) : (
            <div className="space-y-1.5">
              <span className="block text-sm font-medium text-fg">{p.formLevel}</span>
              <NumberStepper
                value={askLevel}
                min={Math.min(20, level + 1)}
                max={20}
                onChange={setAskLevel}
                label={p.formLevel}
                decreaseLabel={`${t.level} -1`}
                increaseLabel={`${t.level} +1`}
              />
            </div>
          )}
          <TextField label={t.reason} value={reason} onChange={setReason} maxLength={ADVANCEMENT_LIMITS.reason} />
          <p className="text-2xs text-fg-muted">{rules.playerAdvancement === 'trusted' ? p.hintTrusted : p.hintPropose}</p>
          <Button variant="secondary" size="sm" busy={busy} disabled={busy || (isXp && (amount === null || amount <= 0)) || (!isXp && level >= 20)} onClick={() => void submit()}>
            {p.send}
          </Button>
        </div>
      )}
      {waiting.length > 0 && (
        <p className="text-2xs text-fg-muted">
          {formatMessage(p.pending, {
            items: waiting
              .map((entry) => (entry.request.kind === 'xp' ? formatMessage(p.xpTotal, { xp: entry.request.amount.toLocaleString(lang) }) : formatMessage(t.levelValue, { level: entry.request.amount })))
              .join(', '),
          })}
        </p>
      )}
    </section>
  );
}
