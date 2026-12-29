/**
 * What a player may enter about their own advancement on the character page
 * (plan 20261206_plan_level_up.md, section 3): experience points or the next
 * level, only where the campaign's rules allow it. The form says whether the
 * entry counts at once or waits for the DM; entries that wait stand below.
 */
import { useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import NumberField from '../base/NumberField';
import TextField from '../base/TextField';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import { ADVANCEMENT_LIMITS, grantedUpTo } from '../../lib/campaign/advancements';
import { AdvancementError } from '../../lib/campaign/advancementStore';
import { countsAtOnce, type CampaignCharacterRules } from '../../lib/campaign/rules';
import { MAX_LEVEL } from '../../lib/rules/srd521/validate';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { AdvancementState } from './useAdvancement';

interface Props {
  state: AdvancementState;
  rules: Pick<CampaignCharacterRules, 'advancement' | 'playerAdvancement'>;
  /** Level of the sheet */
  level: number;
  labels: TranslationDictionary['advancement'];
  closeLabel: string;
  lang: Locale;
}

export default function AdvancementEntry({ state, rules, level, labels, closeLabel, lang }: Props) {
  const p = labels.player;
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = state.value;
  if (!value || rules.advancement === 'free') return null;

  const kind = rules.advancement === 'xp' ? 'xp' : 'level';
  const waiting = value.pending.filter((entry) => entry.request.kind === kind && !countsAtOnce(rules, entry.request));
  const next = level + 1;
  // A level already granted or asked for needs no second request
  const allowed =
    rules.playerAdvancement !== 'none' &&
    (kind === 'xp' || (next <= MAX_LEVEL && grantedUpTo(value.standing, level) < next && !waiting.some((entry) => entry.request.amount >= next)));
  if (!allowed && waiting.length === 0) return null;

  const trusted = countsAtOnce(rules, { kind });
  const entry = kind === 'xp' ? amount : next;
  const action = kind === 'level' ? formatMessage(p.askLevel, { level: next }) : trusted ? p.enterXp : p.proposeXp;
  const close = () => {
    setOpen(false);
    setAmount(null);
    setReason('');
    setError(null);
  };
  const submit = async () => {
    if (entry === null || entry <= 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await state.send(kind, entry, reason);
      showToast(trusted ? p.counted : p.sent);
      close();
    } catch (err) {
      console.error('[advancement] Sending failed:', err);
      // Without an answer it may have arrived: sending again would count twice
      setError(err instanceof AdvancementError ? p.sendFailed : p.sendUnclear);
    } finally {
      setBusy(false);
    }
  };
  const describe = (item: (typeof waiting)[number]) =>
    item.request.kind === 'xp' ? formatMessage(p.xpTotal, { xp: item.request.amount.toLocaleString(lang) }) : formatMessage(p.levelTotal, { level: item.request.amount });

  return (
    // Takes no width of its own, so the head of the sheet stays as it is without the entry
    <div className="w-0 min-w-full space-y-1">
      {allowed && (
        <button type="button" className="realm-details-link -ml-1 whitespace-nowrap" onClick={() => setOpen(true)}>
          <Icon name="plus" />
          {action}
        </button>
      )}
      {waiting.length > 0 && (
        <p className="text-2xs text-fg-muted">{formatMessage(p.pending, { items: new Intl.ListFormat(lang, { type: 'conjunction' }).format(waiting.map(describe)) })}</p>
      )}
      {/* The head centres its text on phones */}
      <div className="text-left">
        <Dialog open={open && allowed} title={action} description={trusted ? p.hintTrusted : kind === 'xp' ? p.hintPropose : p.hintLevel} onClose={close} closeLabel={closeLabel}>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {kind === 'xp' && <NumberField label={p.formXp} value={amount} onChange={setAmount} min={1} max={ADVANCEMENT_LIMITS.xp} />}
            <TextField label={labels.reason} value={reason} onChange={setReason} maxLength={ADVANCEMENT_LIMITS.reason} />
            {error && <Alert tone="danger">{error}</Alert>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" size="sm" disabled={busy} onClick={close}>
                {labels.bar.cancel}
              </Button>
              <Button type="submit" variant="primary" size="sm" busy={busy} disabled={busy || entry === null || entry <= 0}>
                {trusted ? p.enter : p.send}
              </Button>
            </div>
          </form>
        </Dialog>
      </div>
    </div>
  );
}
