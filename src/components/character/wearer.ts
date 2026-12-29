/**
 * "Only for" on the sheet (house rule, src/lib/items/wearers.ts): who wears
 * the items here, whether an item fits them and the words that say so.
 */
import { createContext, useContext, useMemo } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/wearers';
import { fitsWearers, isNamedWearer, mayEquip, type Wearer } from '../../lib/items/wearers';
import { wearersText } from '../../lib/items/wearerView';
import type { ItemLike } from '../../lib/play/equipment';
import type { ItemWearers } from '../../lib/srd/schema';
import { formatMessage } from '../../lib/ui/format';

/** The character of the sheet and the reader's language; null where nothing is worn */
export const WearerContext = createContext<{ wearer: Wearer; lang: string } | null>(null);

/** Whom an item fits, without "Fits only" before it */
export const wearersLine = (wearers: ItemWearers, dictionary: TranslationDictionary, lang: string): string => wearersText(wearers, dictionary.wearers.who, dictionary.rules.sizes, lang);

export interface WearerCheck {
  /** Why the character can't equip the item; null when it can */
  lock: (item: ItemLike) => string | null;
  /** It may only because a Dungeon Master named it, the rest doesn't fit */
  excepted: (item: ItemLike) => boolean;
}

export function useWearerCheck(dictionary: TranslationDictionary): WearerCheck {
  const { wearer = null, lang = 'en' } = useContext(WearerContext) ?? {};
  return useMemo(
    () => ({
      lock: (item) => (item?.data.wearers && wearer && !mayEquip(item, wearer) ? formatMessage(dictionary.wearers.only, { who: wearersLine(item.data.wearers, dictionary, lang) }) : null),
      excepted: (item) => !!wearer && isNamedWearer(item?.data.wearers, wearer.id) && !fitsWearers(item?.data.wearers, wearer),
    }),
    [wearer, dictionary, lang],
  );
}
