/**
 * The picture of a combatant wherever its name shows in an encounter (plan
 * 20261215_plan_encounter_gui.md, G1): player characters show their card's
 * portrait, monsters and NPCs the picture of their join or look event. The
 * frame takes the camp's colour, its faction's sign sits on the corner (plan
 * 20261221/05); defeated combatants are greyed out. The
 * picture is decorative, the name stands beside it. When a DM role reveals a
 * hidden opponent, the fog lifts from its picture once (plan 20261220 phase 8).
 */
import { useEffect, useRef, useState } from 'react';
import EntityAvatar, { type EntityAvatarSize } from '../base/EntityAvatar';
import { later } from '../base/Later';
import SheetLink from '../character/SheetLink';
import { usePortraitUrl } from '../character/usePortraitUrl';
import { useSrdPicture } from '../../lib/srd/useSrdPicture';
import { campOf } from '../../lib/encounters/sides';
import type { Combatant } from '../../lib/encounters/state';
import { monsterArt } from '../../lib/art';
import { artPicturePath } from '../../lib/srd/pictureKinds';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';

const FactionBadge = later(() => import('./FactionBadge'));

/** Pictures large enough for a faction's sign on their corner */
const SIGNED: ReadonlySet<EntityAvatarSize> = new Set(['md', 'md-lg', 'lg']);

interface CombatantAvatarProps {
  combatant: Pick<Combatant, 'kind' | 'side' | 'image' | 'characterId' | 'health'> & { hidden?: boolean; faction?: Combatant['faction']; camp?: Combatant['camp']; away?: boolean };
  portraits: ReadonlyMap<string, CharacterPicture>;
  size?: EntityAvatarSize;
  className?: string;
  /** Without the faction's sign, where its name heads the list or the picture is too small */
  plain?: boolean;
  /** Name of a character whose sheet a click opens (FB-12); never inside another button or link */
  sheetOf?: string;
}

/** The painted fog picture of a creature type that stands for a hidden opponent */
export const fogArtOf = (image: Combatant['image']) => (image && 'art' in image ? monsterArt(image.art.replace(/^monster-/, '')) : null);

export default function CombatantAvatar({ combatant, portraits, size = 'sm', className = '', plain = false, sheetOf }: CombatantAvatarProps) {
  const { image } = combatant;
  const unveiling = useUnveiling(combatant.hidden === true);
  const picture = combatant.characterId ? (portraits.get(combatant.characterId) ?? null) : null;
  const portrait = picture ? ('portrait' in picture ? picture.portrait : null) : image && 'portrait' in image ? image.portrait : null;
  const portraitUrl = usePortraitUrl(portrait);
  const srdUrl = useSrdPicture(combatant.kind === 'pc' ? null : 'monster', image && 'srd' in image ? image.srd : null);
  // A character's painted species portrait, or a creature type's fog picture (plan 20261220, phase 8); unknown ids show the fallback
  const art = picture ? ('art' in picture ? picture.art : null) : fogArtOf(image);
  const artUrl = useSrdPicture('art', art && artPicturePath(art));
  const src = portrait ? portraitUrl : art ? artUrl : srdUrl;
  const crop = portrait ? portrait.crop : image && 'srd' in image ? image.crop : null;
  const avatar = (
    <span className={`realm-combatant-avatar ${className}`} data-camp={combatant.camp ?? campOf(combatant.side)} data-defeated={combatant.health === 'defeated' || combatant.away ? 'true' : undefined} data-unveiling={unveiling ? 'true' : undefined}>
      <EntityAvatar src={src} crop={crop} size={size} shape="square" fallback={combatant.kind === 'pc' ? 'emblem-character' : combatant.kind === 'npc' || combatant.hidden ? 'emblem-silhouette' : 'paw-print'} />
      {combatant.faction && !plain && SIGNED.has(size) && <FactionBadge faction={combatant.faction} corner />}
    </span>
  );
  return sheetOf === undefined ? (
    avatar
  ) : (
    <SheetLink characterId={combatant.characterId} name={sheetOf} picture>
      {avatar}
    </SheetLink>
  );
}

/** UNVEIL_MS after the combatant stops being hidden; the animation lasts that long */
const UNVEIL_MS = 1600;

function useUnveiling(hidden: boolean): boolean {
  const was = useRef(hidden);
  const [unveiling, setUnveiling] = useState(false);
  useEffect(() => {
    const revealed = was.current && !hidden;
    was.current = hidden;
    if (!revealed) return;
    setUnveiling(true);
    const timer = window.setTimeout(() => setUnveiling(false), UNVEIL_MS);
    return () => window.clearTimeout(timer);
  }, [hidden]);
  return unveiling;
}
