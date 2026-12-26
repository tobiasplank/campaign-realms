/** The words of `KeyNotice` */
import Alert from '../../base/Alert';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/keyNotice';
import type { MissingKeys } from '../../../lib/campaign/missingKeys';

export default function KeyNoticeText({ lang, missing }: { lang: Locale; missing: NonNullable<MissingKeys> }) {
  return (
    <div className="px-4 pt-4 sm:px-6">
      <Alert tone={missing === 'waiting' ? 'info' : 'warning'}>{getTranslations(lang).keyNotice[missing]}</Alert>
    </div>
  );
}
