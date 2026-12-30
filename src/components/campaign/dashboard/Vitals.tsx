/**
 * Hit points and what stands beside them on the campaign's overview
 * (redesign, stage 5): the reader's own character, and for DM roles everyone
 * while a session runs. Draws nothing and tells the group what it read; it
 * loads the rules only then. A character is read again when its sheet or its
 * play state was stored anew.
 */
import { useEffect, useRef } from 'react';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import type { CampaignCharacterRecord, CharacterRecord } from '../../../lib/characters/wire';
import type { Identity } from '../../../lib/crypto/identity';
import { loadCharacterSheets } from '../../../lib/encounters/initiative';
import { currentHp, emptyPlayState, limitsOf, openedPlayState, playLimits } from '../../../lib/play/state';
import { hasSpells } from '../../../lib/rules/srd521/featureSpells';
import { loadWizardSources } from '../../../lib/srd/wizardSources';
import type { Vital } from './vital';

interface Props {
  campaignId: string;
  identity: Identity;
  own: readonly CharacterRecord[];
  shared: readonly CampaignCharacterRecord[];
  onRead: (vitals: ReadonlyMap<string, Vital>) => void;
}

const stored = ({ sections }: CharacterRecord | CampaignCharacterRecord) => `${sections.sheet?.envelope.revision}:${sections.state?.envelope.revision}`;

export default function Vitals({ campaignId, identity, own, shared, onRead }: Props) {
  const known = useRef(new Map<string, { stored: string; vital: Vital | null }>());

  useEffect(() => {
    const changed = <T extends CharacterRecord | CampaignCharacterRecord>(records: readonly T[]) => records.filter((record) => {
      const before = known.current.get(record.id);
      // What stayed closed is tried again: the key may have come since
      return !before?.vital || before.stored !== stored(record);
    });
    const [ownNew, sharedNew] = [changed(own), changed(shared)];
    if (ownNew.length + sharedNew.length === 0) return;
    let active = true;
    void (async () => {
      const [keys, sources] = await Promise.all([ensureCampaignKeys(campaignId, identity), loadWizardSources()]);
      const sheets = await loadCharacterSheets({ campaignId, keys, identity, sources, own: ownNew, shared: sharedNew });
      if (!active) return;
      for (const record of [...ownNew, ...sharedNew]) {
        const derived = sheets.get(record.id);
        // A play state that is there and stays closed says nothing about the hit points
        const play = derived?.play ?? (record.sections.state || !ownNew.some(({ id }) => id === record.id) ? null : emptyPlayState());
        let hp: Vital['hp'] = null;
        if (derived && play) {
          const limits = playLimits(derived.sheet, derived.content, derived.revision);
          const state = openedPlayState(play, limits);
          hp = { current: currentHp(state, limitsOf(state, limits)), max: limitsOf(state, limits).maxHp };
        }
        known.current.set(record.id, {
          stored: stored(record),
          vital: derived ? { hp, armor: derived.sheet.armorClass.value, initiative: derived.sheet.initiative, spells: hasSpells(derived.sheet) } : null,
        });
      }
      onRead(new Map([...known.current].flatMap(([id, { vital }]) => (vital ? [[id, vital] as const] : []))));
    })().catch((err: unknown) => console.error('[dashboard] Reading the hit points failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
  }, [campaignId, identity, own, shared, onRead]);

  return null;
}
