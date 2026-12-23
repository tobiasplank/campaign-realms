/**
 * The picture of a combatant wherever its name shows in an encounter (plan
 * 20261215_plan_encounter_gui.md, G1): player characters show their card's
 * portrait, monsters and NPCs the picture of their join or look event. The
 * frame takes the side's colour; defeated combatants are greyed out. The
 * picture is decorative, the name stands beside it. When a DM role reveals a
 * hidden opponent, the fog lifts from its picture once (plan 20261220 phase 8).
 */
import { useEffect, useRef, useState } from 'react';
import EntityAvatar, { type EntityAvatarSize } from '../base/EntityAvatar';
import SheetLink from '../character/SheetLink';
import { usePortraitUrl } from '../character/usePortraitUrl';
import { srdImageUrl } from '../../lib/assets';
import { campOf } from '../../lib/encounters/prepared';
import type { Combatant } from '../../lib/encounters/state';
import { artThumbUrl, monsterArt } from '../../lib/art';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';

interface CombatantAvatarProps {
  combatant: Pick<Combatant, 'kind' | 'side' | 'image' | 'characterId' | 'health'> & { hidden?: boolean };
  portraits: ReadonlyMap<string, CharacterPicture>;
  size?: EntityAvatarSize;
  className?: string;
  /** Name of a character whose sheet a click opens (FB-12); never inside another button or link */
  sheetOf?: string;
}

export default function CombatantAvatar({ combatant, portraits, size = 'sm', className = '', sheetOf }: CombatantAvatarProps) {
  const { image } = combatant;
  const unveiling = useUnveiling(combatant.hidden === true);
  const picture = combatant.characterId ? (portraits.get(combatant.characterId) ?? null) : null;
  const portrait = picture ? ('portrait' in picture ? picture.portrait : null) : image && 'portrait' in image ? image.portrait : null;
  const portraitUrl = usePortraitUrl(portrait);
  let src = portrait ? portraitUrl : image && 'srd' in image ? srdImageUrl(image.srd) : null;
  if (picture && 'art' in picture) src = artThumbUrl(picture.art);
  // A creature type's fog picture (plan 20261220, phase 8); unknown ids show the fallback
  const typeArt = !picture && image && 'art' in image ? monsterArt(image.art.replace(/^monster-/, '')) : null;
  if (typeArt) src = artThumbUrl(typeArt);
  const crop = portrait ? portrait.crop : image && 'srd' in image ? image.crop : null;
  const avatar = (
    <span className={`realm-combatant-avatar ${className}`} data-camp={campOf(combatant.side)} data-defeated={combatant.health === 'defeated' ? 'true' : undefined} data-unveiling={unveiling ? 'true' : undefined}>
      <EntityAvatar src={src} crop={crop} size={size} shape="square" fallback={combatant.kind === 'pc' ? 'emblem-character' : combatant.kind === 'npc' || combatant.hidden ? 'emblem-silhouette' : 'paw-print'} />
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
