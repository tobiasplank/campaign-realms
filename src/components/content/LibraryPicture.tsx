/**
 * The small picture of an entry in the campaign's library and the catalog
 * (redesign, plan 20261230_plan_redesign_foundation.md, stage 10): the
 * picture of the SRD entry it is or stands for, otherwise a symbol: the
 * school of a spell, or one of its kind. Whole packs load for a kind, never
 * a single picture, so nothing tells which entries a campaign has ([SEC-1]).
 */
import { PictureOrIcon } from '../base/EntityAvatar';
import type { IconName } from '../base/Icon';
import { SCHOOL_ICONS } from '../character/schoolIcons';
import { entryArt } from '../../lib/art';
import type { ResolvedEntry } from '../../lib/campaignContent/resolve';
import { parseContentRef, toSpellSchool } from '../../lib/srd/content';
import { artPicturePath, defaultPicturePath, isPictureKind, type ViewPackKind } from '../../lib/srd/pictureKinds';
import { useStoredPicture } from '../../lib/srd/useSrdPicture';
import '../../styles/library.css';

const KIND_ICONS: Record<ResolvedEntry['kind'], IconName> = {
  class: 'swords',
  subclass: 'layers',
  species: 'trees',
  background: 'scroll-text',
  feat: 'sparkles',
  spell: 'wand',
  item: 'package',
  language: 'languages',
  monster: 'skull',
  commoner: 'user',
};

function pictureOf(kind: ResolvedEntry['kind'], srdKey: string | undefined): { pack: ViewPackKind | null; path: string | null } {
  if (kind === 'commoner') return { pack: null, path: null };
  if (kind === 'class' || kind === 'species') {
    const art = srdKey ? entryArt(kind, srdKey) : null;
    return { pack: 'art', path: art && artPicturePath(art) };
  }
  const ref = srdKey ? parseContentRef(srdKey) : null;
  return { pack: kind === 'item' || kind === 'spell' || kind === 'monster' ? kind : 'option', path: ref?.source === 'srd' && isPictureKind(ref.kind) ? defaultPicturePath(ref.kind, ref.slug) : null };
}

export default function LibraryPicture({ entry, className = '' }: { entry: Pick<ResolvedEntry, 'kind' | 'srdKey' | 'facts'>; className?: string }) {
  const { pack, path } = pictureOf(entry.kind, entry.srdKey);
  const { src } = useStoredPicture(pack, path ? { srd: path } : null);
  const school = entry.kind === 'spell' ? toSpellSchool(entry.facts.school) : null;
  return (
    <span className={`realm-library__picture realm-picture-rows__picture ${className}`} aria-hidden="true">
      <PictureOrIcon src={src} icon={school ? SCHOOL_ICONS[school] : KIND_ICONS[entry.kind]} />
    </span>
  );
}
