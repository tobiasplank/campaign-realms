/**
 * Who can take part in an encounter (phase P5c; split from EncountersApp.tsx,
 * fix plan documentation/20261223_audit_2a_fixplan.md, S9): the choices of the
 * wizard and the picker with their names and details, and which characters and
 * levels participants stand for.
 */
import { useCallback, useMemo } from 'react';
import '../../i18n/parts/encounters';
import { loadStatBlock } from '../../lib/companions/creatures';
import { monsterChase } from '../../lib/encounters/pursuit';
import { recordOf } from '../../lib/validate';
import { campOf, type ParticipantSource, type PreparedParticipant } from '../../lib/encounters/prepared';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import { surpriseSeats } from '../../lib/encounters/surprise';
import { sourceKey, type EncounterSources, type SourceOption } from '../../lib/encounters/sources';
import { later } from '../base/Later';
import type { usePartyData } from '../campaign/workspace/usePartyData';
import type { OpenEncountersProps } from './encounterPages';

const ParticipantDetails = later(() => import('./ParticipantDetails'), { spinner: true });

export function useParticipants({ campaignBase, dictionary, lang, records }: OpenEncountersProps, sources: EncounterSources | null, parties: ReturnType<typeof usePartyData>, sheets: ReadonlyMap<string, DerivedSheet>) {
  const t = dictionary.encounters;
  const options = useMemo<Record<ParticipantSource, SourceOption[]>>(
    () => ({
      srd: sources?.srd ?? [],
      creature: sources?.creatures ?? [],
      npc: sources?.npcs ?? [],
      pc: sources?.characters ?? [],
      party: parties.parties.map((party) => ({ source: 'party' as const, ref: party.id, name: parties.nameOf(party.name) })),
    }),
    [sources, parties],
  );
  const names = useMemo(() => new Map(Object.values(options).flat().map((option) => [sourceKey(option.source, option.ref), option.name])), [options]);
  const nameOf = useCallback(
    (participant: Pick<PreparedParticipant, 'source' | 'ref' | 'label'>) => participant.label ?? names.get(sourceKey(participant.source, participant.ref)) ?? t.unknownParticipant,
    [names, t.unknownParticipant],
  );
  const characterNames = useMemo(() => new Map((sources?.characters ?? []).map((option) => [option.ref, option.name])), [sources]);
  const partyMembers = useCallback(
    (partyId: string) =>
      parties.memberships.filter((member) => member.partyId === partyId && member.status === 'active').flatMap((member) => {
        const name = characterNames.get(member.characterId);
        return name ? [name] : [];
      }),
    [parties.memberships, characterNames],
  );
  /** Whose portrait stands for a party */
  const faceOf = useCallback((partyId: string) => parties.memberships.find((member) => member.partyId === partyId && member.status === 'active')?.characterId, [parties.memberships]);
  const details = useCallback(
    (option: Pick<SourceOption, 'source' | 'ref' | 'name'>) => (
      <ParticipantDetails
        option={option}
        full={options[option.source].find((candidate) => candidate.ref === option.ref)}
        partyMembers={option.source === 'party' ? partyMembers(option.ref) : []}
        campaignBase={campaignBase}
        dictionary={dictionary}
        locale={lang}
      />
    ),
    [options, partyMembers, campaignBase, dictionary, lang],
  );
  /** Walking Speed of a participant, of a party its slowest member's; null for whoever has none here */
  const speedOf = useCallback(
    async ({ source, ref }: PreparedParticipant): Promise<number | null> => {
      if (source === 'srd' || source === 'creature') {
        const data = source === 'srd' ? (await loadStatBlock(ref))?.data : options.creature.find((option) => option.ref === ref)?.statBlock?.data;
        return (data && monsterChase(recordOf(data))?.speed) ?? null;
      }
      if (source === 'npc') return null;
      const members = source === 'pc' ? [ref] : parties.memberships.filter((member) => member.partyId === ref && member.status === 'active').map((member) => member.characterId);
      const speeds = members.flatMap((id) => sheets.get(id)?.sheet.speed ?? []);
      return speeds.length > 0 ? Math.min(...speeds) : null;
    },
    [options, parties.memberships, sheets],
  );
  /** The characters on our side, parties as their members */
  const characterIdsOf = useCallback(
    (participants: readonly PreparedParticipant[]) => {
      const ids = new Set<string>();
      for (const item of participants) {
        if (campOf(item.side) !== 'friend') continue;
        if (item.source === 'pc') ids.add(item.ref);
        if (item.source === 'party') for (const member of parties.memberships) if (member.partyId === item.ref && member.status === 'active') ids.add(member.characterId);
      }
      return [...ids];
    },
    [parties.memberships],
  );
  const levelsOf = useCallback(
    (participants: readonly PreparedParticipant[]) =>
      characterIdsOf(participants).flatMap((id) => {
        const level = sheets.get(id)?.sheet.level;
        return level ? [level] : [];
      }),
    [characterIdsOf, sheets],
  );

  /** Everyone who would stand in a fight with these participants, to choose who is surprised */
  const seatsOf = useCallback(
    (participants: readonly PreparedParticipant[]) => {
      const known = new Set(records.map((record) => record.id));
      return surpriseSeats(participants, {
        nameOf,
        membersOf: (partyId) => parties.memberships.filter((member) => member.partyId === partyId && member.status === 'active').map((member) => member.characterId),
        characterName: (id) => (known.has(id) ? (characterNames.get(id) ?? t.unknownParticipant) : null),
      });
    },
    [records, nameOf, parties.memberships, characterNames, t.unknownParticipant],
  );

  return { options, names, nameOf, partyMembers, faceOf, details, speedOf, levelsOf, seatsOf };
}
