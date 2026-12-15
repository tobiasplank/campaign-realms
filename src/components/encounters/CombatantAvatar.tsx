/**
 * The picture of a combatant wherever its name shows in an encounter (plan
 * 20261215_plan_encounter_gui.md, G1): player characters show their card's
 * portrait, monsters and NPCs the picture of their join or look event. The
 * frame takes the side's colour; defeated combatants are greyed out. The
 * picture is decorative, the name stands beside it.
 */
import EntityAvatar, { type EntityAvatarSize } from '../base/EntityAvatar';
import { usePortraitUrl } from '../character/usePortraitUrl';
import { srdImageUrl } from '../../lib/assets';
import { campOf } from '../../lib/encounters/prepared';
import type { Combatant } from '../../lib/encounters/state';
import type { PortraitRef } from '../../lib/rules/srd521/parse';

interface CombatantAvatarProps {
  combatant: Pick<Combatant, 'kind' | 'side' | 'image' | 'characterId' | 'health'>;
  portraits: ReadonlyMap<string, PortraitRef>;
  size?: EntityAvatarSize;
  className?: string;
}

export default function CombatantAvatar({ combatant, portraits, size = 'sm', className = '' }: CombatantAvatarProps) {
  const { image } = combatant;
  const portrait = combatant.characterId ? (portraits.get(combatant.characterId) ?? null) : image && 'portrait' in image ? image.portrait : null;
  const portraitUrl = usePortraitUrl(portrait);
  const src = portrait ? portraitUrl : image && 'srd' in image ? srdImageUrl(image.srd) : null;
  const crop = portrait ? portrait.crop : image && 'srd' in image ? image.crop : null;
  return (
    <span className={`realm-combatant-avatar ${className}`} data-camp={campOf(combatant.side)} data-defeated={combatant.health === 'defeated' ? 'true' : undefined}>
      <EntityAvatar src={src} crop={crop} size={size} shape="square" fallback={combatant.kind === 'pc' ? 'emblem-character' : combatant.kind === 'npc' ? 'emblem-silhouette' : 'paw-print'} />
    </span>
  );
}
