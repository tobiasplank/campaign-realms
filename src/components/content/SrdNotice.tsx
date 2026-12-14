/**
 * The CC-BY-4.0 notice under SRD texts (`[LEGAL-2]`), with the adaptation
 * note for entries a platform admin changed (phase I1 of
 * 20261214_plan_content_images_and_srd_editing.md) and the image credit.
 */
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';

interface SrdNoticeProps {
  dictionary: TranslationDictionary;
  modified?: boolean;
  credit?: string;
  className?: string;
}

export default function SrdNotice({ dictionary, modified, credit, className = '' }: SrdNoticeProps) {
  const t = dictionary.srdEntry;
  return (
    <p className={`text-2xs text-fg-faint ${className}`}>
      {t.notice}
      {modified && ` ${t.modified}`}
      {credit && ` ${formatMessage(t.imageCredit, { credit })}`}
    </p>
  );
}
