/**
 * One paper on the table of a trade (plan 20261221_plan_next_stage/07,
 * phase 3): the same small paper with its kind, its seal and what stands
 * outside for everyone. The side that holds it also reads its title. The
 * shelf of a shop shows its papers the same way. A row of a list on a surface
 * (`realm-surface realm-list-rule`).
 */
import type { ReactNode } from 'react';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/documents';
import type { PaperLook } from '../../../lib/campaign/paperLook';
import { formatMessage } from '../../../lib/ui/format';
import { paperName } from './paperName';

const OutsidePaper = later(() => import('../../documents/OutsidePaper'));

interface PaperLineProps {
  /** How it looks from outside; null when that can't be read */
  look: PaperLook | null;
  /** Only for its holder */
  title?: string;
  gone?: boolean;
  /** Beside the goods of both sides: a text with {paper} that says who gives it */
  given?: string;
  /** Its holder changed it since it lies there */
  changed?: boolean;
  dictionary: TranslationDictionary;
  /** Put down or take back */
  children?: ReactNode;
}

export default function PaperLine({ look, title, gone = false, changed = false, given, dictionary, children }: PaperLineProps) {
  const t = dictionary.documents.trade;
  const name = paperName(look, dictionary);
  const outside = gone ? t.gone : !look ? t.unreadable : look.cover.trim() ? formatMessage(t.outside, { text: look.cover }) : t.outsideEmpty;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
      <span className="flex min-w-0 flex-1 basis-48 items-center gap-3">
        <span className="grid h-14 w-16 shrink-0 place-items-center" data-thing aria-hidden="true">
          {look && !gone ? <OutsidePaper look={look} /> : <Icon name="mail" className="text-gold" />}
        </span>
        <span className="min-w-0">
          <span className="realm-picture-rows__name">{given ? formatMessage(given, { paper: name }) : name}</span>
          <span className={`block break-words text-2xs ${gone || !look ? 'text-warning' : 'text-fg-muted'}`}>{outside}</span>
          {title && <span className="block break-words text-2xs text-fg-muted">{formatMessage(t.ownTitle, { title })}</span>}
          {changed && !gone && <span className="block text-2xs text-warning">{t.changed}</span>}
        </span>
      </span>
      {children}
    </li>
  );
}
