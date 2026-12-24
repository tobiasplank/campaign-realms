/**
 * Choosing the real item for a text item (plan
 * 20261221_plan_next_stage/06_text_items.md, phases 3, 5 and 7): suggestions
 * with their reason, an own search, or a new item. In mode `replace` it is
 * exchanged at once, for others who carry one of the same name only after a
 * switch for each; in mode `prepare` the choice stays a secret of the DM roles.
 */
import { useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import SearchField from '../../base/SearchField';
import Toggle from '../../base/Toggle';
import { formatPurse } from '../currency/labels';
import { KIND_ICONS } from '../../character/sheet/itemIcons';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import '../../../i18n/parts/vocabulary';
import { copperToCoins } from '../../../lib/campaign/inventory';
import type { HeldText } from '../../../lib/campaign/textReplace';
import { cardKind, cardRarity } from '../../../lib/items/cards';
import { closedState, suggestCandidates } from '../../../lib/items/exchangeItems';
import { certainSuggestion, suggestItems, type SuggestReason } from '../../../lib/items/suggest';
import { earlierRefs, type TextBoard } from '../../../lib/items/textBoard';
import { parseContentRef } from '../../../lib/srd/content';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import type { DistributionLedger } from './useDistributionLedger';
import '../../../styles/campaign.css';

const MATCHES_MAX = 8;

interface ReplaceDialogProps {
  mode: 'replace' | 'prepare';
  /** The text item, and everyone else who carries one of the same name */
  targets: readonly [HeldText, ...HeldText[]];
  /** Chosen in advance: prepared, already used elsewhere, or just created */
  chosen: string | null;
  ledger: DistributionLedger;
  board: TextBoard;
  holderName: (holder: string) => string;
  /** Starts a new item with this name; `template`: the chosen rules item */
  onCreate: (template: string | null) => void;
  onSubmit: (targets: HeldText[], ref: string) => Promise<boolean>;
  onClose: () => void;
  dictionary: TranslationDictionary;
  lang: Locale;
}

export default function ReplaceDialog({ mode, targets, chosen, ledger, board, holderName, onCreate, onSubmit, onClose, dictionary, lang }: ReplaceDialogProps) {
  const t = dictionary.textBoard;
  const [first, ...others] = targets;
  const { item } = first;
  const { content } = ledger.items;
  const [search, setSearch] = useState('');
  const [also, setAlso] = useState<ReadonlySet<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const busy = useDelayedFlag(saving);

  const label = (value: string) => ledger.labelOf({ ref: value, quantity: 1 });
  const candidates = useMemo(() => suggestCandidates(ledger.items, board.carried), [ledger.items, board.carried]);
  const suggestions = useMemo(() => suggestItems(item, candidates, earlierRefs(board, item.name).map((value) => content.current(value))), [item, candidates, board, content]);
  // Only what bears exactly this name is chosen in advance, anything else the DM picks
  const [picked, setPicked] = useState(() => chosen ?? certainSuggestion(suggestions));
  // A choice made before someone saved the item again moves to the new revision
  const ref = picked && content.get('item', content.current(picked))?.ref;
  const needle = search.trim().toLocaleLowerCase(lang);
  const matches = useMemo(() => {
    if (!needle) return [];
    const starts = (value: string) => Number(!value.toLocaleLowerCase(lang).startsWith(needle));
    return candidates
      .filter((candidate) => candidate.names.some((name) => name.toLocaleLowerCase(lang).includes(needle)))
      .map((candidate) => ({ ref: candidate.ref, name: ledger.labelOf({ ref: candidate.ref, quantity: 1 }) }))
      .sort((a, b) => starts(a.name) - starts(b.name) || compareLabels(a.name, b.name, lang));
  }, [candidates, needle, lang, ledger]);

  const reasonText = (reason: SuggestReason) => (reason.kind === 'matches' ? formatMessage(t.reasons.matches, { word: reason.word }) : t.reasons[reason.kind]);
  const option = (value: string, reason: string | null) => {
    const entry = content.get('item', value);
    if (!entry) return null;
    const rarity = cardRarity(entry.data);
    const facts = [
      parseContentRef(value)?.source === 'campaign' ? t.campaignItem : null,
      rarity === 'mundane' ? null : dictionary.vocabulary.rarities[rarity],
      entry.data.cost ? formatPurse(copperToCoins(entry.data.cost, ledger.book), ledger.book, dictionary.currencies, lang) : null,
    ].filter(Boolean);
    const on = ref === value;
    return (
        <button key={value} type="button" role="radio" aria-checked={on} className="realm-option-card realm-text-item-option" onClick={() => setPicked(value)}>
          <span className="realm-text-item-icon" aria-hidden="true">
            <Icon name={KIND_ICONS[cardKind(value, entry.data)]} />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-fg">{label(value)}</span>
            {facts.length > 0 && <span className="block text-2xs text-fg-muted">{facts.join(' · ')}</span>}
            {reason && <span className="block text-2xs text-accent">{reason}</span>}
            {closedState(ledger.items, value) === 'secret' && (
              <span className="flex items-start gap-1 text-2xs text-fg-muted">
                <Icon name="eye-off" className="mt-0.5 shrink-0" />
                {mode === 'prepare' ? t.secretUntil : t.stillSecret}
              </span>
            )}
          </span>
          {on && <Icon name="check-circle" className="text-lg text-accent" />}
        </button>
    );
  };

  const suggested = new Set(suggestions.map((entry) => entry.ref));
  // What was chosen in advance or found by searching stays in sight
  const extra = ref && !suggested.has(ref) && !matches.slice(0, MATCHES_MAX).some((entry) => entry.ref === ref) ? ref : null;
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
        <div role="radiogroup" aria-label={t.chooseItem} className="space-y-4">
          {extra && (
            <section className="space-y-2">
              <h3 className="font-serif text-base font-bold text-heading">{t.chosen}</h3>
              <div className="space-y-2">{option(extra, null)}</div>
            </section>
          )}
          <section className="space-y-3">
            <SearchField label={t.search} value={search} onChange={setSearch} placeholder={t.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} />
            {needle && matches.length === 0 && <p className="text-xs text-fg-muted">{t.noMatches}</p>}
            {matches.length > 0 && <div className="space-y-2">{matches.slice(0, MATCHES_MAX).map((entry) => option(entry.ref, null))}</div>}
            {matches.length > MATCHES_MAX && <p className="text-2xs text-fg-muted">{formatMessage(t.moreMatches, { count: matches.length - MATCHES_MAX })}</p>}
            <Button variant="secondary" size="sm" icon="plus" onClick={() => onCreate(null)}>
              {t.create}
            </Button>
          </section>
          <section className="space-y-2">
            <h3 className="font-serif text-base font-bold text-heading">{t.suggestions}</h3>
            {suggestions.length === 0 ? <p className="text-xs text-fg-muted">{t.noSuggestions}</p> : <div className="space-y-2">{suggestions.map((entry) => option(entry.ref, reasonText(entry.reason)))}</div>}
          </section>
        </div>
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
