/**
 * The frame of a character sheet (redesign, stage 6): the head stands on the
 * left while the tabs beside it scroll; where there is no room for both it
 * lies above them, on phones with the portrait as its background. There the
 * first tab shows the whole head and the others a short one: name, hit
 * points and Armor Class (`SheetBrief`), unless `whole`. Styles in sheet.css.
 */
import type { ReactNode } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/play.css';
import '../../styles/sheet.css';

/** What stays in view of a sheet that is scrolled */
export interface SheetBrief {
  hp: number;
  max: number;
  temp: number;
  armor: number;
}

export function BriefValues({ brief, dictionary }: { brief: SheetBrief; dictionary: TranslationDictionary }) {
  const t = dictionary.characters;
  return (
    <>
      <span className="realm-sheet-brief__label">{t.play.hpShort}</span> <span className="realm-num">{formatMessage(t.play.hpOf, { value: brief.hp, max: brief.max })}</span>
      {brief.temp > 0 && <span className="realm-num text-gold"> +{brief.temp}</span>}
      <span className="realm-sheet-brief__label ml-4">{t.sheet.armorClassShort}</span> <span className="realm-num">{brief.armor}</span>
    </>
  );
}

export default function SheetLayout({ head, down = false, whole = false, children }: { head: ReactNode; /** At 0 hit points the portrait loses its color */ down?: boolean; /** Every tab shows the whole head: a sheet without values has no first tab that would */ whole?: boolean; children: ReactNode }) {
  return (
    <div className="realm-sheet" data-down={down || undefined} data-whole={whole || undefined}>
      <div className="realm-sheet__grid">
        {head}
        <div className="min-w-0 space-y-6">{children}</div>
      </div>
    </div>
  );
}
