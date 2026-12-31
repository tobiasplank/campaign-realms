/**
 * Base primitive: the search finds nothing, or less than there is, because of
 * the chosen filter (redesign, drawings stil-m-1 to -3). Says how many hits
 * wait elsewhere and leads there with one tap (`otherHits`,
 * src/lib/ui/otherHits.ts). Below a list it is one line; in place of one it
 * says that nothing was found, on a `stage` where a whole page is empty.
 */
import type { ReactNode } from 'react';
import '../../i18n/parts/base';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import Button from './Button';
import EmptyArt from './EmptyArt';

interface OtherHitsProps {
  dictionary: TranslationDictionary;
  query: string;
  /** Name of the chosen filter; null where several questions narrow the list and the way out is to drop them all */
  chosen: string | null;
  /** `label` is the filter that shows the hits */
  hits: { label: string; count: number; more: boolean };
  onShow: () => void;
  /** Clears search and filter; left out where the page offers it already */
  onReset?: () => void;
  stage?: boolean;
  /** Other ways on that the page has */
  more?: ReactNode;
}

export default function OtherHits({ dictionary, query, chosen, hits, onShow, onReset, stage = false, more }: OtherHitsProps) {
  const t = dictionary.ui.otherHits;
  const texts = chosen === null ? t.unfiltered : t.filtered;
  const text = formatMessage((hits.more ? texts.more : texts.none)[hits.count === 1 ? 'one' : 'many'], { chosen: chosen ?? '', query: query.trim(), filter: hits.label, count: hits.count });
  const ways = (
    <>
      <Button variant="ghost" onClick={onShow}>
        {chosen === null ? t.unfiltered.show : formatMessage(t.filtered.show, { filter: hits.label })}
      </Button>
      {onReset && !hits.more && (
        <Button variant="ghost" icon="rotate-ccw" onClick={onReset}>
          {t.reset}
        </Button>
      )}
      {more}
    </>
  );
  if (stage && !hits.more)
    return (
      <EmptyArt size="stage" title={t.title} more={ways}>
        <span role="status" className="wrap-anywhere">
          {text}
        </span>
      </EmptyArt>
    );
  return (
    <div>
      {!hits.more && <p className="font-serif text-xl text-heading">{t.title}</p>}
      <p role="status" className="text-sm wrap-anywhere text-fg-secondary">
        {text}
      </p>
      <div className="-ml-3 flex flex-wrap gap-x-3">{ways}</div>
    </div>
  );
}
