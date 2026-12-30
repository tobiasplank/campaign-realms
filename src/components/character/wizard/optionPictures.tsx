/**
 * The picture of a feat, subclass, background or language on its option card
 * (plan 20261221_plan_next_stage/08_pictures.md): an icon until the packs are
 * there, and for options of the campaign without one, so the cards of a list
 * stay alike. Lists where no option has a picture show none. The picture itself
 * loads later (OptionPicture.tsx), the tile keeps its place.
 */
import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import type { IconName } from '../../base/Icon';
import { later } from '../../base/Later';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { ChoiceSlot } from '../../../lib/rules/srd521/types';
import { onPicturesChange, picturesWanted } from '../../../lib/ui/pictures';

const ICONS = { feat: 'star', subclass: 'shield', background: 'scroll-text', language: 'languages' } as const satisfies Record<string, IconName>;
type OptionKind = keyof typeof ICONS;

/** The content kind whose pictures the options of a slot have */
export const pictureKindOf = (slot: Pick<ChoiceSlot, 'kind'>): OptionKind | null => (slot.kind === 'feat' || slot.kind === 'subclass' || slot.kind === 'language' ? slot.kind : null);

const Picture = later(() => import('./OptionPicture'));

/**
 * Whether pictures are on. Every wizard asks for all of them when it opens,
 * those of spells too, whatever its steps show ([SEC-1]); what loads them comes later, because the
 * content wizard needs these steps only for one kind of creature
 */
export function useOptionPictures(): boolean {
  const wanted = useSyncExternalStore(onPicturesChange, picturesWanted, () => false);
  useEffect(() => {
    if (!wanted) return;
    import('./OptionPicture').then(({ askForPictures }) => (['option', 'item', 'spell'] as const).forEach(askForPictures)).catch((err: unknown) => console.error('[srd] Loading pictures failed:', err));
  }, [wanted]);
  return wanted;
}

/** The picture of an item or a spell in a list to choose from, its symbol until it is there */
export const thingPicture = (pack: 'option' | 'item' | 'spell', entry: { image?: unknown } | null, icon: IconName): ReactNode => (
  <span className="realm-art realm-option-picture">
    <Picture pack={pack} entry={entry} icon={icon} />
  </span>
);

/** The pictures for the cards of one list, or null when they show none */
export function optionPictures(on: boolean, content: RulesContent, kind: OptionKind | null, refs: readonly string[]): ((ref: string) => ReactNode) | null {
  if (!on || !kind || !refs.some((ref) => content.get(kind, ref)?.image !== undefined)) return null;
  return (ref) => (
    <span className="realm-art realm-option-picture">
      <Picture entry={content.get(kind, ref)} icon={ICONS[kind]} />
    </span>
  );
}
