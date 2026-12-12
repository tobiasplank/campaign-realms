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
        if (active) setTargets({ parties, characters: [...own, ...others].sort((a, b) => a.name.localeCompare(b.name)) });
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

const modeOf = (rule: CharacterOptionRule | undefined): Mode => (!rule ? 'off' : rule.scope === 'all' ? 'all' : 'selected');

interface UnlockEditorProps {
  rule: CharacterOptionRule | undefined;
  targets: { parties: OpenParty[]; characters: CharacterName[] } | null;
  locale: string;
  busy: boolean;
  labels: TranslationDictionary['contentManager']['unlockScope'];
  onSave: (rule: CharacterOptionRule | null) => void;
}

export default function UnlockEditor({ rule, targets, locale, busy, labels, onSave }: UnlockEditorProps) {
  const [mode, setMode] = useState<Mode>(modeOf(rule));
  const [parties, setParties] = useState<string[]>(rule && rule.scope !== 'all' ? rule.scope.parties : []);
  const [characters, setCharacters] = useState<string[]>(rule && rule.scope !== 'all' ? rule.scope.characters : []);
  const [approval, setApproval] = useState(rule?.requiresApproval ?? false);

  const toggle = (list: string[], set: (next: string[]) => void, id: string, checked: boolean) => set(checked ? [...list, id] : list.filter((value) => value !== id));

  const next: CharacterOptionRule | null =
    mode === 'off'
      ? null
      : {
          scope: mode === 'all' ? 'all' : { parties, characters },
          ...(approval ? { requiresApproval: true } : {}),
        };
  const changed = JSON.stringify(next) !== JSON.stringify(rule ?? null);
  const emptySelection = mode === 'selected' && parties.length === 0 && characters.length === 0;

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <p className="text-sm font-medium text-fg">{labels.title}</p>
        <p className="text-xs text-fg-muted">{labels.hint}</p>
      </div>
      <SegmentedControl<Mode>
        label={labels.title}
        value={mode}
        onChange={setMode}
        options={(['off', 'all', 'selected'] as const).map((value) => ({ value, label: labels.modes[value] }))}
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
                  checked={parties.includes(party.id)}
                  label={localize(party.name, locale, ['en'])}
                  onChange={(checked) => toggle(parties, setParties, party.id, checked)}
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
                  checked={characters.includes(character.id)}
                  label={character.name}
                  onChange={(checked) => toggle(characters, setCharacters, character.id, checked)}
                />
              ))
            )}
          </fieldset>
          <p className="text-2xs text-fg-muted sm:col-span-2">{labels.selectedNote}</p>
        </div>
      )}
      {mode !== 'off' && <Checkbox checked={approval} onChange={setApproval} label={labels.requiresApproval} description={labels.requiresApprovalHint} />}
      <div className="flex justify-end">
        <Button variant="primary" size="sm" icon="check" busy={busy} disabled={!changed || emptySelection} onClick={() => onSave(next)}>
          {labels.save}
        </Button>
      </div>
    </div>
  );
}
