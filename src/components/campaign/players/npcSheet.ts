/** What the three sheets of an NPC's page have in common: with a stat block, with class levels and without values */
import type { ReactNode } from 'react';
import type { HeadParts as SheetHeadParts } from '../../character/CharacterHeader';
import type { RulesLabels } from '../../character/labels';
import type { SheetPersona } from '../../character/sheet/PersonaStory';
import type { InventoryLedgerView } from '../../character/useInventoryLedger';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Locale } from '../../../i18n';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterStorySection } from '../../../lib/rules/srd521/parse';

/** What a sheet puts into the page's head */
export interface HeadParts extends SheetHeadParts {
  /** The stat block's name, or species, class and level */
  about?: string;
}

export interface NpcSheetProps {
  name: string;
  userId: string;
  lang: Locale;
  dictionary: TranslationDictionary;
  content: RulesContent;
  labels: RulesLabels;
  inventory: InventoryLedgerView | null;
  /** With the note of DM roles in its place, for the search */
  story: CharacterStorySection | null;
  persona: SheetPersona;
  /** The picture in the middle of the paper doll */
  portrait: ReactNode;
  /** The row above the head */
  top: (saving: boolean) => ReactNode;
  head: (parts: HeadParts) => ReactNode;
}
