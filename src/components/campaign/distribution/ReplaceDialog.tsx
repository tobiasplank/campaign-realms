/**
 * Choosing the real item for a text item (plan
 * 20261221_plan_next_stage/06_text_items.md, phases 3, 5 and 7): suggestions
 * with their reason, an own search, or a new item. In mode `replace` it is
 * exchanged at once, for others who carry one of the same name only after a
 * switch for each; in mode `prepare` the choice stays a secret of the DM roles.
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Toggle from '../../base/Toggle';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/players';
import type { HeldText } from '../../../lib/campaign/textReplace';
import { closedState } from '../../../lib/items/exchangeItems';
import { certainSuggestion } from '../../../lib/items/suggest';
import type { TextBoard } from '../../../lib/items/textBoard';
import { parseContentRef } from '../../../lib/srd/content';
import { formatMessage } from '../../../lib/ui/format';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import ItemChoice, { useItemSuggestions } from './ItemChoice';
import type { DistributionLedger } from './useDistributionLedger';

interface ReplaceDialogProps {
  mode: 'replace' | 'prepare';
  /** The text item, and everyone else who carries one of the same name */
  targets: readonly [HeldText, ...HeldText[]];
  /** Chosen in advance: prepared, already used elsewhere, or just created */
  chosen: string | null;
  ledger: DistributionLedger;
  board: TextBoard;
  /** Why the last try failed; a toast would stay behind the dialog */
  failure: string | null;
  holderName: (holder: string) => string;
  /** Starts a new item with this name; `template`: the chosen rules item */
  onCreate: (template: string | null) => void;
  onSubmit: (targets: HeldText[], ref: string) => Promise<boolean>;
  onClose: () => void;
  dictionary: TranslationDictionary;
  lang: Locale;
}

export default function ReplaceDialog({ mode, targets, chosen, ledger, board, failure, holderName, onCreate, onSubmit, onClose, dictionary, lang }: ReplaceDialogProps) {
  const t = dictionary.textBoard;
  const [first, ...others] = targets;
  const { item } = first;
  const { content } = ledger.items;
  const [also, setAlso] = useState<ReadonlySet<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const busy = useDelayedFlag(saving);

  const label = (value: string) => ledger.labelOf({ ref: value, quantity: 1 });
  const { candidates, suggestions } = useItemSuggestions(ledger, board, item);
  // Only what bears exactly this name is chosen in advance, anything else the DM picks
  const [picked, setPicked] = useState(() => chosen ?? certainSuggestion(suggestions));
  // A choice made before someone saved the item again moves to the new revision
  const ref = picked && content.get('item', content.current(picked))?.ref;
  const chosenTargets = [first, ...others.filter((_, index) => also.has(index))];
  const names = new Intl.ListFormat(lang, { type: 'conjunction' }).format(chosenTargets.map((target) => holderName(target.holder)));
  const template = ref && parseContentRef(ref)?.source === 'srd' ? ref : null;
  const submit = async () => {
    if (!ref || saving) return;
    setSaving(true);
    if (!(await onSubmit(chosenTargets, ref))) setSaving(false);
  };

  return (
    <Dialog
      open
      title={formatMessage(mode === 'replace' ? t.replaceTitle : t.prepareTitle, { item: item.name })}
      description={formatMessage(t.holding, { holder: holderName(first.holder), count: item.quantity })}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          {failure && (
            <Alert tone="danger" className="basis-full">
              {failure}
            </Alert>
          )}
          {mode === 'replace' && first.offered && (
            <Alert tone="warning" className="basis-full">
              {formatMessage(t.offered, { names: holderName(first.holder) })}
            </Alert>
          )}
          {mode === 'replace' && ref && !first.offered && closedState(ledger.items, ref) === 'secret' && (
            <Alert tone="warning" className="basis-full">
              {formatMessage(t.opensOnReplace, { item: label(ref) })}
            </Alert>
          )}
          {mode === 'replace' && !ref && <p className="min-w-0 basis-full text-2xs text-fg-secondary sm:mr-auto sm:basis-0 sm:grow">{t.chooseFirst}</p>}
          {mode === 'replace' && ref && !first.offered && (
            <p className="min-w-0 basis-full text-2xs text-fg-secondary sm:mr-auto sm:basis-0 sm:grow" aria-live="polite">
              {formatMessage(t.replacedAt, { names })}
            </p>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" icon={mode === 'replace' ? 'swap' : 'eye-off'} busy={busy} disabled={!ref || saving || (mode === 'replace' && first.offered)} onClick={() => void submit()}>
            {mode === 'prepare' ? t.prepare : chosenTargets.length > 1 ? formatMessage(t.replaceAt, { count: chosenTargets.length }) : t.replace}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {item.text && <blockquote className="whitespace-pre-wrap break-words border-l-2 border-line-gold pl-3 text-sm text-fg-secondary">{item.text}</blockquote>}
        {mode === 'prepare' && <Alert tone="info">{t.prepareHint}</Alert>}
        <ItemChoice ledger={ledger} candidates={candidates} suggestions={suggestions} picked={ref || null} onPick={setPicked} secretText={mode === 'prepare' ? t.secretUntil : t.stillSecret} dictionary={dictionary} lang={lang}>
          <Button variant="secondary" size="sm" icon="plus" onClick={() => onCreate(null)}>
            {t.create}
          </Button>
        </ItemChoice>
        {template && (
          <Button variant="ghost" size="sm" icon="plus" onClick={() => onCreate(template)}>
            {formatMessage(t.createLike, { item: label(template) })}
          </Button>
        )}
        {mode === 'replace' && others.length > 0 && (
          <section className="space-y-3 rounded-xl border border-line-subtle bg-surface-sunken p-4">
            <h3 className="font-serif text-base font-bold text-heading">{t.othersTitle}</h3>
            {others.map((other, index) => (
              <Toggle
                key={`${other.holder}-${index}`}
                checked={also.has(index)}
                onChange={(on) => setAlso((current) => new Set(on ? [...current, index] : [...current].filter((entry) => entry !== index)))}
                label={formatMessage(t.holding, { holder: holderName(other.holder), count: other.item.quantity })}
                disabled={other.offered}
                description={other.offered ? t.offeredHere : other.item.text === item.text ? undefined : (other.item.text ?? t.noDescription)}
              />
            ))}
          </section>
        )}
      </div>
    </Dialog>
  );
}
