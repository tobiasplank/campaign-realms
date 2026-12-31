/**
 * Choosing the real item for a text item (plan
 * 20261221_plan_next_stage/06_text_items.md, phases 3, 5 and 7): suggestions
 * with their reason, an own search, or a new item. In mode `replace` it is
 * exchanged at once, for others who carry one of the same name only where
 * they are chosen; in mode `prepare` the choice stays a secret of the DM roles.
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
import HolderChecks from '../shared/HolderChecks';
import ItemChoice, { useItemSuggestions } from './ItemChoice';
import type { DistributionLedger } from './useDistributionLedger';

type Mode = 'replace' | 'prepare';

interface ReplaceDialogProps {
  /** How it begins; a switch in the dialog changes it */
  mode: Mode;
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
  onCreate: (mode: Mode, template: string | null) => void;
  onSubmit: (mode: Mode, targets: HeldText[], ref: string) => Promise<boolean>;
  onClose: () => void;
  dictionary: TranslationDictionary;
  lang: Locale;
}

export default function ReplaceDialog({ mode: begun, targets, chosen, ledger, board, failure, holderName, onCreate, onSubmit, onClose, dictionary, lang }: ReplaceDialogProps) {
  const t = dictionary.textBoard;
  const [first] = targets;
  const { item } = first;
  const { content } = ledger.items;
  const [mode, setMode] = useState(begun);
  // Whoever it was opened for; the others only when they are chosen
  const [where, setWhere] = useState<string[]>(() => (first.offered ? [] : ['0']));
  const [saving, setSaving] = useState(false);
  const busy = useDelayedFlag(saving);

  const label = (value: string) => ledger.labelOf({ ref: value, quantity: 1 });
  const { candidates, suggestions } = useItemSuggestions(ledger, board, item);
  // Only what bears exactly this name is chosen in advance, anything else the DM picks
  const [picked, setPicked] = useState(() => chosen ?? certainSuggestion(suggestions));
  // A choice made before someone saved the item again moves to the new revision
  const ref = picked && content.get('item', content.current(picked))?.ref;
  const chosenTargets = mode === 'prepare' ? [first] : targets.filter((_, index) => where.includes(String(index)));
  const template = ref && parseContentRef(ref)?.source === 'srd' ? ref : null;
  const submit = async () => {
    if (!ref || saving || chosenTargets.length === 0) return;
    setSaving(true);
    if (!(await onSubmit(mode, chosenTargets, ref))) setSaving(false);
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
          {mode === 'replace' && targets.every((target) => target.offered) && (
            <Alert tone="warning" className="basis-full">
              {formatMessage(t.offered, { names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(targets.map((target) => holderName(target.holder))) })}
            </Alert>
          )}
          {mode === 'replace' && ref && chosenTargets.length > 0 && closedState(ledger.items, ref) === 'secret' && (
            <Alert tone="warning" className="basis-full">
              {formatMessage(t.opensOnReplace, { item: label(ref) })}
            </Alert>
          )}
          {!ref && <p className="min-w-0 basis-full text-2xs text-fg-secondary sm:mr-auto sm:basis-0 sm:grow">{t.chooseFirst}</p>}
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" busy={busy} disabled={!ref || saving || chosenTargets.length === 0} onClick={() => void submit()}>
            {mode === 'prepare' ? t.prepare : chosenTargets.length > 1 ? formatMessage(t.replaceAt, { count: chosenTargets.length }) : t.replace}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {item.text && <p className="whitespace-pre-wrap break-words text-sm text-fg-secondary">{item.text}</p>}
        <ItemChoice ledger={ledger} candidates={candidates} suggestions={suggestions} picked={ref || null} onPick={setPicked} secretText={mode === 'prepare' ? t.secretUntil : t.stillSecret} dictionary={dictionary} lang={lang}>
          <Button variant="ghost" size="sm" icon="plus" onClick={() => onCreate(mode, null)}>
            {t.create}
          </Button>
          {template && (
            <Button variant="ghost" size="sm" icon="plus" onClick={() => onCreate(mode, template)}>
              {formatMessage(t.createLike, { item: label(template) })}
            </Button>
          )}
        </ItemChoice>
        {mode === 'replace' && targets.length > 1 && (
          <HolderChecks
            title={t.where}
            holders={targets.map((target, index) => ({
              key: String(index),
              holder: target.holder,
              name: holderName(target.holder),
              picture: ledger.pictures.get(target.holder),
              disabled: target.offered,
              detail: target.offered ? t.offeredHere : target.item.text === item.text ? formatMessage(t.pieces, { count: target.item.quantity }) : (target.item.text ?? t.noDescription),
            }))}
            chosen={where}
            onChange={setWhere}
            t={dictionary.distribution}
            lang={lang}
          />
        )}
        <div className="realm-surface px-4 py-3">
          <Toggle checked={mode === 'prepare'} onChange={(on) => setMode(on ? 'prepare' : 'replace')} label={t.prepare} description={t.prepareHint} />
        </div>
      </div>
    </Dialog>
  );
}
