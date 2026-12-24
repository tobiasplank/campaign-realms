/**
 * The documents a character carries, on the inventory tab of its sheet (plan
 * 20261221_plan_next_stage/07, phase 3). Players see their own papers, DM
 * roles those of the character.
 */
import PaperTray, { styles } from './PaperTray';
import type { SheetPapers } from './SheetPapers';
import type { TranslationDictionary } from '../../i18n/en';
import { carriedDocuments } from '../../lib/documents/view';
import '../../styles/sheet.css';

export { styles };

export default function SheetDocuments({ characterId, ...place }: SheetPapers & { lang: string; dictionary: TranslationDictionary }) {
  return (
    <PaperTray
      {...place}
      id="sheet-documents"
      // Without the people a player still sees what they hold
      choose={(documents, { recipients }) => carriedDocuments(documents, characterId, recipients ?? (place.isDm ? null : 'reader'))}
      frame={({ id, title, link }, tray) => (
        <section className="realm-frame realm-frame--standard realm-surface realm-inventory-card" data-drawing="3" aria-labelledby={id}>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 id={id} className="font-serif text-lg font-bold text-heading">
              {title}
            </h3>
            {link}
          </div>
          {tray}
        </section>
      )}
    />
  );
}
