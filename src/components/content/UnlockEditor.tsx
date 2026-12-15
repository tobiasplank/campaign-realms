/**
 * Unlocking campaign content for characters (plan section 7.9, phase 10b):
 * off, for all characters, or for selected parties and single characters,
 * optionally with an explicit DM approval.
 */
import { useEffect, useState } from 'react';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import SegmentedControl from '../base/SegmentedControl';
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { CharacterOptionRule } from '../../lib/campaignContent/payload';
import { localize } from '../../lib/srd/content';
import { loadParties, type OpenParty } from '../../lib/campaign/parties';
import { openOwnSection } from '../../lib/characters/client';
import { openGrantedSection } from '../../lib/characters/sharing';
import type { CampaignCharacterLists } from '../../lib/characters/server';
import { compareLabels } from '../../lib/ui/collate';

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
        const response = await fetch(`/api/campaigns/${campaignId}/characters`);
        const lists = (await response.json()) as { success: boolean } & CampaignCharacterLists;
        const parties = await loadParties(campaignId, keys, identity, nameOf);
        const own = await Promise.all(
          (lists.own ?? []).map(async (record) => {
            const card = await openOwnSection(record.id, 'card', record.sections.card, identity);
            return { id: record.id, name: card.ok ? card.value.name || unnamed : unnamed };
          }),
        );
        const others = await Promise.all(
          (lists.others ?? []).map(async (record) => {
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

type Targets = { parties: OpenParty[]; characters: CharacterName[] } | null;
type Labels = TranslationDictionary['contentManager']['unlockScope'];

/** A selection of parties and characters with nothing chosen */
export const emptyUnlockSelection = (rule: CharacterOptionRule | null): boolean =>
  rule !== null && rule.scope !== 'all' && rule.scope.parties.length === 0 && rule.scope.characters.length === 0;

interface UnlockScopeFieldsProps {
  value: CharacterOptionRule | null;
  onChange: (rule: CharacterOptionRule | null) => void;
  targets: Targets;
  locale: string;
  labels: Labels;
}

/**
 * Who may use an entry: nobody, all characters, or chosen parties and
 * characters, optionally with a DM approval. Used by the library and the
 * content wizard.
 */
export function UnlockScopeFields({ value, onChange, targets, locale, labels }: UnlockScopeFieldsProps) {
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

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <p className="text-sm font-medium text-fg">{labels.title}</p>
        <p className="text-xs text-fg-muted">{labels.hint}</p>
      </div>
      <SegmentedControl<Mode>
        label={labels.title}
        value={mode}
        onChange={(next) => onChange(build(next, kept, approval))}
        options={(['off', 'all', 'selected'] as const).map((option) => ({ value: option, label: labels.modes[option] }))}
      />
      {mode === 'selected' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-fg-secondary">{labels.parties}</legend>
            {!targets ? null : targets.parties.length === 0 ? (
              <p className="text-xs text-fg-muted">{labels.noParties}</p>
            ) : (
              targets.parties.map((party) => (
                <Checkbox
                  key={party.id}
                  checked={kept.parties.includes(party.id)}
                  label={localize(party.name, locale, ['en'])}
                  onChange={(checked) => toggle('parties', party.id, checked)}
                />
              ))
            )}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-fg-secondary">{labels.characters}</legend>
            {!targets ? null : targets.characters.length === 0 ? (
              <p className="text-xs text-fg-muted">{labels.noCharacters}</p>
            ) : (
              targets.characters.map((character) => (
                <Checkbox
                  key={character.id}
                  checked={kept.characters.includes(character.id)}
                  label={character.name}
                  onChange={(checked) => toggle('characters', character.id, checked)}
                />
              ))
            )}
          </fieldset>
          <p className="text-2xs text-fg-muted sm:col-span-2">{labels.selectedNote}</p>
        </div>
      )}
      {mode !== 'off' && (
        <Checkbox checked={approval} onChange={(on) => onChange(build(mode, kept, on))} label={labels.requiresApproval} description={labels.requiresApprovalHint} />
      )}
    </div>
  );
}

interface UnlockEditorProps {
  rule: CharacterOptionRule | undefined;
  targets: Targets;
  locale: string;
  busy: boolean;
  labels: Labels;
  onSave: (rule: CharacterOptionRule | null) => void;
}

/** The library's editor: the scope fields plus a save button */
export default function UnlockEditor({ rule, targets, locale, busy, labels, onSave }: UnlockEditorProps) {
  const [next, setNext] = useState<CharacterOptionRule | null>(rule ?? null);
  const changed = JSON.stringify(next) !== JSON.stringify(rule ?? null);
  return (
    <div className="space-y-3">
      <UnlockScopeFields value={next} onChange={setNext} targets={targets} locale={locale} labels={labels} />
      <div className="flex justify-end">
        <Button variant="primary" size="sm" icon="check" busy={busy} disabled={!changed || emptyUnlockSelection(next)} onClick={() => onSave(next)}>
          {labels.save}
        </Button>
      </div>
    </div>
  );
}
