/**
 * One paper on the table of a trade (plan 20261221_plan_next_stage/07,
 * phase 3): "a paper" and what stands on its outside. The side that holds it
 * also sees its title.
 */
import type { ReactNode } from 'react';
import Icon from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/documents';
import { formatMessage } from '../../../lib/ui/format';

interface PaperLineProps {
  /** What stands outside; null when it can't be read */
  cover: string | null;
  title?: string;
  sealed?: boolean;
  gone?: boolean;
  dictionary: TranslationDictionary;
  /** Put down or take back */
  children?: ReactNode;
}

export default function PaperLine({ cover, title, sealed = false, gone = false, dictionary, children }: PaperLineProps) {
  const t = dictionary.documents.trade;
  const outside = gone ? t.gone : cover === null ? t.unreadable : cover.trim() ? formatMessage(t.outside, { text: cover }) : t.outsideEmpty;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-sunken px-2.5 py-2 text-xs">
      <span className="flex min-w-0 flex-1 basis-40 items-center gap-2.5">
        <Icon name="mail" className="shrink-0 text-gold" />
        <span className="min-w-0">
          <span className="block break-words text-fg">{title || t.one}</span>
          <span className={`block break-words text-2xs ${gone || cover === null ? 'text-warning' : 'text-fg-muted'}`}>{sealed && !gone ? `${outside} · ${t.sealed}` : outside}</span>
        </span>
      </span>
      {children}
    </li>
  );
}
