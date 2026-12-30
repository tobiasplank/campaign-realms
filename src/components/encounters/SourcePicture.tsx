/**
 * Pictures of what can take part in an encounter (redesign, plan
 * 20261230_plan_redesign_foundation.md), before it has a fight: monsters,
 * creatures and NPCs with the pictures they would join with, characters with
 * their portrait, a party with the portrait of its first member.
 */
import { useEffect, useMemo, useState } from 'react';
import type { CombatantImage } from '../../lib/encounters/events';
import type { ParticipantSource, PreparedParticipant } from '../../lib/encounters/prepared';
import { sourceKey } from '../../lib/encounters/sources';
import CombatantAvatar from './CombatantAvatar';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';

type Seen = { source: ParticipantSource; ref: string };

export interface PictureSources {
  imagesFor: (participants: readonly PreparedParticipant[]) => Promise<ReadonlyMap<string, CombatantImage>>;
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** A character of a party, whose portrait stands for all of it */
  faceOf: (partyId: string) => string | undefined;
}

/** The pictures of what a list shows; those once found stay while the list changes */
export function useSourceImages(shown: readonly Seen[], imagesFor: PictureSources['imagesFor']): ReadonlyMap<string, CombatantImage> {
  const [images, setImages] = useState<ReadonlyMap<string, CombatantImage>>(new Map());
  const wanted = shown.filter((item) => item.source !== 'pc' && item.source !== 'party').map((item) => sourceKey(item.source, item.ref));
  const list = [...new Set(wanted)].sort().join(',');
  const asked = useMemo<PreparedParticipant[]>(() => {
    const byKey = new Map(shown.map((item) => [sourceKey(item.source, item.ref), item]));
    return (list ? list.split(',') : []).flatMap((key) => {
      const item = byKey.get(key);
      return item ? [{ key, source: item.source, ref: item.ref, count: 1, side: 'enemies' as const }] : [];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the list of keys says all that is asked for
  }, [list]);
  useEffect(() => {
    if (asked.length === 0) return;
    let active = true;
    // A failure is logged there and leaves the symbols
    void imagesFor(asked).then((found) => active && setImages((known) => new Map([...known, ...found])));
    return () => {
      active = false;
    };
  }, [asked, imagesFor]);
  return images;
}

interface SourcePictureProps extends Pick<PictureSources, 'portraits' | 'faceOf'> {
  of: Seen;
  images: ReadonlyMap<string, CombatantImage>;
}

export default function SourcePicture({ of, images, portraits, faceOf }: SourcePictureProps) {
  const character = of.source === 'pc' ? of.ref : of.source === 'party' ? faceOf(of.ref) : undefined;
  return (
    <CombatantAvatar
      combatant={{
        kind: of.source === 'pc' || of.source === 'party' ? 'pc' : of.source === 'npc' ? 'npc' : 'monster',
        side: 'neutral',
        health: 'unhurt',
        image: images.get(sourceKey(of.source, of.ref)) ?? null,
        ...(character ? { characterId: character } : {}),
      }}
      portraits={portraits}
      className="realm-fight-portrait"
    />
  );
}
