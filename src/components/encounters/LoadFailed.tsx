/**
 * The encounters or the running fight could not be loaded: with nothing on
 * the page yet it says so, otherwise the last known state stays and a note
 * above it says that it may be old. Both offer to try again.
 */
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { TranslationDictionary } from '../../i18n/en';
import Alert from '../base/Alert';
import Button from '../base/Button';

export default function LoadFailed({ dictionary, known, retry }: { dictionary: TranslationDictionary; known: boolean; retry: () => void }) {
  const t = dictionary.encounters;
  return (
    <div className={known ? 'mb-6 space-y-3' : 'space-y-3'}>
      <Alert tone={known ? 'warning' : 'danger'}>{known ? t.loadStale : t.loadFailed}</Alert>
      <Button variant="secondary" size="sm" icon="rotate-ccw" onClick={retry}>
        {dictionary.srdEntry.retry}
      </Button>
    </div>
  );
}
