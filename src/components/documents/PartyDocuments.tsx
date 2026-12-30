/**
 * The documents in a party's chest, below its items (plan
 * 20261221_plan_next_stage/07, phase 3). Every member can read them, and
 * whoever takes one has it alone.
 */
import PaperTray, { styles } from './PaperTray';
import type { PaperPlace } from './SheetPapers';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/documents';
import { chestDocuments } from '../../lib/documents/view';

export { styles };

export default function PartyDocuments({ partyId, ...place }: PaperPlace & { partyId: string; lang: string; dictionary: TranslationDictionary }) {
  return (
    <PaperTray
      {...place}
      shared
      id={`chest-documents-${partyId}`}
      choose={(documents, { recipients }) => chestDocuments(documents, partyId, recipients)}
      frame={({ id, title, link }, tray) => (
        <section aria-labelledby={id}>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 id={id} className="font-serif text-xl font-semibold text-heading">
              {title}
            </h3>
            {link}
          </div>
          <p className="mt-1 text-2xs text-fg-muted">{place.dictionary.documents.chest.hint}</p>
          {tray}
        </section>
      )}
    />
  );
}
