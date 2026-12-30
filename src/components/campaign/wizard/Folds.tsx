/**
 * Folds: parts of a page that open one at a time and say in one line what is
 * set while they are closed (redesign, stage 10: rules, pursuits, currencies,
 * wear). `open` shows all of them under headings, as phones do in the
 * settings; `rows` puts them on one surface. A picture belongs to a part and
 * stands beside the list where there is room.
 */
import { useId, useState, type ReactNode } from 'react';
import Artwork from '../../base/Artwork';
import Icon from '../../base/Icon';
import type { ArtId } from '../../../lib/art';
import '../../../styles/campaign-setup.css';

export interface Fold {
  key: string;
  title: string;
  /** What is set, while the part is closed */
  summary?: string;
  picture?: ArtId;
  content: ReactNode;
}

interface FoldsProps {
  folds: readonly Fold[];
  /** All parts stand open under their headings */
  open?: boolean;
  /** On one surface, with painted lines between the parts */
  rows?: boolean;
  /** The part that is open at first */
  first?: string;
  /** Heading level of the titles */
  level?: 3 | 4;
}

export default function Folds({ folds, open = false, rows = false, first, level = 3 }: FoldsProps) {
  const id = useId();
  const [shown, setShown] = useState<string | null>(first ?? null);
  const Title = `h${level}` as const;
  const picture = (folds.find((fold) => fold.key === shown) ?? folds[0])?.picture;

  const list = (
    <div className={rows ? 'realm-surface realm-setup-rows' : 'realm-setup-folds'}>
      {folds.map((fold) => {
        const isOpen = open || fold.key === shown;
        return (
          <section key={fold.key} className="realm-setup-fold" data-open={isOpen || undefined} aria-labelledby={`${id}-${fold.key}-title`}>
            <Title className="realm-setup-fold__head">
              {open ? (
                <span id={`${id}-${fold.key}-title`} className="realm-setup-fold__title">{fold.title}</span>
              ) : (
                <button type="button" className="realm-setup-fold__button" aria-expanded={isOpen} aria-controls={`${id}-${fold.key}`} onClick={() => setShown(isOpen ? null : fold.key)}>
                  <span className="min-w-0 flex-1">
                    <span id={`${id}-${fold.key}-title`} className="realm-setup-fold__title">{fold.title}</span>
                    {!isOpen && fold.summary && <span className="realm-setup-hint">{fold.summary}</span>}
                  </span>
                  <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} className="shrink-0" />
                </button>
              )}
            </Title>
            {isOpen && (
              <div id={`${id}-${fold.key}`} className="realm-setup-fold__content">
                {fold.content}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );

  if (open || !folds.some((fold) => fold.picture)) return list;
  return (
    <div className="realm-setup-beside">
      {list}
      <div className="realm-setup-beside__picture" aria-hidden="true">
        {picture && <Artwork key={picture} id={picture} sizes="15rem" />}
      </div>
    </div>
  );
}
