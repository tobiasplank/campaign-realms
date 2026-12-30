/**
 * Every painted species portrait in one dialog, grouped by species (plan
 * 20261220, phase 8): a character may take the picture of another species
 * too. The species come from the rules content, so their names follow the
 * page's language; species without painted portraits are left out.
 */
import ArtPicture from '../../base/ArtPicture';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import { speciesPortraits } from '../../../lib/art';
import { formatMessage } from '../../../lib/ui/format';
import type { StepProps } from './types';
import '../../../styles/sheet.css';

interface Props {
  open: boolean;
  onClose: () => void;
  /** The chosen painted portrait, when no own portrait is uploaded */
  selected: string | null;
  onSelect: (id: string) => void;
  content: StepProps['content'];
  labels: StepProps['labels'];
  t: StepProps['t']['speciesStep'];
  closeLabel: string;
}

export default function PortraitGallery({ open, onClose, selected, onSelect, content, labels, t, closeLabel }: Props) {
  const groups = content
    .list('species')
    .map((entry) => ({ ref: entry.ref, name: labels.text(entry.name), portraits: speciesPortraits(entry.ref) }))
    .filter((group) => group.portraits.length > 0);
  return (
    <Dialog open={open} size="lg" title={t.portraitAll} description={t.portraitAllText} onClose={onClose} closeLabel={closeLabel}>
      <div className="grid gap-5 md:grid-cols-2">
        {groups.map((group) => (
          <section key={group.ref} className="space-y-2">
            <h3 className="font-serif text-lg font-medium text-heading">{group.name}</h3>
            <div role="radiogroup" aria-label={group.name} className="realm-portrait-choices">
              {group.portraits.map((id, index) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={selected === id}
                  aria-label={formatMessage(t.portraitOf, { species: group.name, number: index + 1 })}
                  className="realm-portrait-choice"
                  onClick={() => {
                    onSelect(id);
                    onClose();
                  }}
                >
                  <ArtPicture id={id} />
                  {selected === id && <Icon name="check" className="realm-portrait-choice__mark" />}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
