/**
 * Unlocking campaign content for characters (plan section 7.9, phase 10b):
 * off, for all characters, or for selected parties and single characters,
 * optionally with an explicit DM approval.
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import ChoiceRows from '../base/ChoiceRows';
import Dialog from '../base/Dialog';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/library';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { CharacterOptionRule } from '../../lib/campaignContent/payload';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { localize } from '../../lib/srd/content';
import { loadParties, type OpenParty } from '../../lib/campaign/parties';
import { fetchCampaignCharacterLists, openOwnSection } from '../../lib/characters/client';
import { openGrantedSection } from '../../lib/characters/sharing';
import { compareLabels } from '../../lib/ui/collate';
import { formatMessage } from '../../lib/ui/format';

type Mode = 'off' | 'all' | 'selected';

export interface CharacterName {
  id: string;
  name: string;
}

/** Parties and the names of the campaign's characters, opened in the browser */
export function useUnlockTargets(campaignId: string, keys: CampaignKeys, identity: Identity, locale: string, unnamed: string) {
  const [targets, setTargets] = useState<{ parties: OpenParty[]; characters: CharacterName[] } | null>(null);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const nameOf = (text: Parameters<typeof localize>[0]) => localize(text, locale, ['en']);
        const lists = await fetchCampaignCharacterLists(campaignId);
        const parties = await loadParties(campaignId, keys, identity, nameOf);
        const own = await Promise.all(
          lists.own.map(async (record) => {
            const card = await openOwnSection(record.id, 'card', record.sections.card, identity);
            return { id: record.id, name: card.ok ? card.value.name || unnamed : unnamed };
          }),
        );
        const others = await Promise.all(
          lists.others.map(async (record) => {
            const card = await openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, keys);
            return { id: record.id, name: card.ok ? `${card.value.name || unnamed} (${record.owner.name})` : unnamed };
          }),
        );
        if (active) setTargets({ parties, characters: [...own, ...others].sort((a, b) => compareLabels(a.name, b.name, locale)) });
      } catch (err) {
        console.error('[content] Loading parties and characters failed:', err);
        if (active) setTargets({ parties: [], characters: [] });
      }
    })();
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, locale, unnamed]);
  return targets;
}

const modeOf = (rule: CharacterOptionRule | null | undefined): Mode => (!rule ? 'off' : rule.scope === 'all' ? 'all' : 'selected');

export type UnlockTargets = { parties: OpenParty[]; characters: CharacterName[] } | null;
type Labels = TranslationDictionary['contentManager']['unlockScope'];

/** A selection of parties and characters with nothing chosen */
export const emptyUnlockSelection = (rule: CharacterOptionRule | null): boolean =>
  rule !== null && rule.scope !== 'all' && rule.scope.parties.length === 0 && rule.scope.characters.length === 0;

interface UnlockScopeFieldsProps {
  value: CharacterOptionRule | null;
  onChange: (rule: CharacterOptionRule | null) => void;
  targets: UnlockTargets;
  locale: string;
  labels: Labels;
  /** The window around it already asks the question */
  hideTitle?: boolean;
}

/**
 * Who may use an entry: nobody, all characters, or chosen parties and
 * characters, optionally with a DM approval. Used by the library and the
 * content wizard.
 */
export function UnlockScopeFields({ value, onChange, targets, locale, labels, hideTitle }: UnlockScopeFieldsProps) {
  const mode = modeOf(value);
  // The chosen parties and characters stay while switching to another mode and back
  const [kept, setKept] = useState<{ parties: string[]; characters: string[] }>(value && value.scope !== 'all' ? value.scope : { parties: [], characters: [] });
  const approval = value?.requiresApproval ?? false;
  const build = (nextMode: Mode, selection: { parties: string[]; characters: string[] }, withApproval: boolean): CharacterOptionRule | null =>
    nextMode === 'off' ? null : { scope: nextMode === 'all' ? 'all' : selection, ...(withApproval ? { requiresApproval: true } : {}) };
  const toggle = (key: 'parties' | 'characters', id: string, checked: boolean) => {
    const selection = { ...kept, [key]: checked ? [...kept[key], id] : kept[key].filter((entry) => entry !== id) };
    setKept(selection);
    onChange(build('selected', selection, approval));
  };

  const boxes = [
    ...(targets?.parties ?? []).map((party) => ({ key: 'parties' as const, id: party.id, label: localize(party.name, locale, ['en']), what: labels.party })),
    ...(targets?.characters ?? []).map((character) => ({ key: 'characters' as const, id: character.id, label: character.name, what: labels.character })),
  ];

  return (
    <div className="space-y-4">
      <ChoiceRows<Mode>
        label={labels.title}
        hideLabel={hideTitle}
        value={mode}
        onChange={(next) => onChange(build(next, kept, approval))}
        options={(['off', 'all', 'selected'] as const).map((option) => ({ value: option, label: labels.modes[option], detail: labels.modeHints[option] }))}
      />
      {mode === 'selected' && targets && (
        <fieldset aria-describedby="unlock-readers">
          <legend className="sr-only">{labels.modes.selected}</legend>
          {boxes.length === 0 ? (
            <p className="text-xs text-fg-secondary">{labels.nobodyYet}</p>
          ) : (
            <div className="realm-surface realm-list-rule px-4">
              {boxes.map(({ key, id, label, what }) => (
                <div key={id} className="py-2.5">
                  <Checkbox checked={kept[key].includes(id)} label={label} description={what} onChange={(checked) => toggle(key, id, checked)} />
                </div>
              ))}
            </div>
          )}
          <p id="unlock-readers" className="mt-1.5 text-2xs text-fg-secondary">
            {labels.selectedNote}
          </p>
        </fieldset>
      )}
      {mode !== 'off' && (
        <div className="realm-surface px-4 py-3">
          <Checkbox checked={approval} onChange={(on) => onChange(build(mode, kept, on))} label={labels.requiresApproval} description={labels.requiresApprovalHint} />
        </div>
      )}
      <p className="text-2xs text-fg-secondary">{labels.hint}</p>
    </div>
  );
}

interface UnlockEditorProps {
  /** The entry's name */
  name: string;
  rule: CharacterOptionRule | undefined;
  targets: UnlockTargets;
  locale: string;
  busy: boolean;
  dictionary: TranslationDictionary;
  /** Throws when it could not be saved */
  onSave: (rule: CharacterOptionRule | null) => Promise<void>;
}

/** On small screens the window scrolls, and the reason stands at its top */
const bringIntoView = (node: HTMLElement | null) => node?.scrollIntoView({ block: 'nearest' });

/** The library's row: who may use the entry, and the window that changes it */
export default function UnlockEditor({ name, rule, targets, locale, busy, dictionary, onSave }: UnlockEditorProps) {
  const labels = dictionary.contentManager.unlockScope;
  const [editing, setEditing] = useState(false);
  const [next, setNext] = useState<CharacterOptionRule | null>(rule ?? null);
  /** Why the last try failed; the choice stays, and the same one may be saved again: a part of it may be stored */
  const [failure, setFailure] = useState<string | null>(null);
  const changed = JSON.stringify(next) !== JSON.stringify(rule ?? null);
  const scope = rule?.scope;
  const names =
    scope && scope !== 'all'
      ? [
          ...(targets?.parties ?? []).filter((party) => scope.parties.includes(party.id)).map((party) => localize(party.name, locale, ['en'])),
          ...(targets?.characters ?? []).filter((character) => scope.characters.includes(character.id)).map((character) => character.name),
        ]
      : [];
  const who = !rule ? labels.nobody : names.length > 0 ? new Intl.ListFormat(locale, { type: 'conjunction' }).format(names) : labels.modes[modeOf(rule)];
  const save = async () => {
    setFailure(null);
    try {
      await onSave(next);
      setEditing(false);
    } catch (err) {
      console.error('[content] Saving who may use an entry failed:', err);
      // The server says why it refused; without its words it was the connection
      setFailure((err instanceof ContentRequestError && err.message) || labels.failed);
    }
  };
  return (
    <div className="realm-surface flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold">{labels.row}</p>
        <p className="text-2xs text-fg-secondary">{rule?.requiresApproval ? formatMessage(labels.withApproval, { who }) : who}</p>
      </div>
      <Button
        size="sm"
        aria-haspopup="dialog"
        aria-label={formatMessage(labels.changeLabel, { name })}
        onClick={() => {
          setNext(rule ?? null);
          setFailure(null);
          setEditing(true);
        }}
      >
        {labels.change}
      </Button>
      {editing && (
        <Dialog
          open
          size="sm"
          title={labels.title}
          description={name}
          onClose={() => setEditing(false)}
          closeLabel={dictionary.ui.close}
          footer={
            <>
              <Button variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
                {dictionary.ui.cancel}
              </Button>
              <Button variant="primary" busy={busy} disabled={busy || (!changed && !failure) || emptyUnlockSelection(next)} onClick={() => void save()}>
                {labels.save}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {failure && (
              <div ref={bringIntoView}>
                <Alert tone="danger">{failure}</Alert>
              </div>
            )}
            <UnlockScopeFields value={next} onChange={setNext} targets={targets} locale={locale} labels={labels} hideTitle />
          </div>
        </Dialog>
      )}
    </div>
  );
}
