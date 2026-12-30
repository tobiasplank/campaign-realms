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
import '../../styles/fight.css';

interface LoadFailedProps {
  dictionary: TranslationDictionary;
  known: boolean;
  /** A running fight is shown whose newest state is missing: nobody acts on it */
  locked?: boolean;
  /** The member may not read the fight any more */
  denied?: boolean;
  retry: () => void;
}

export default function LoadFailed({ dictionary, known, locked = false, denied = false, retry }: LoadFailedProps) {
  const t = dictionary.encounters;
  return (
    <Alert
      tone={known ? 'warning' : 'danger'}
      className={known ? 'realm-fight-stale mb-6' : undefined}
      action={
        <Button size="sm" onClick={retry}>
          {dictionary.srdEntry.retry}
        </Button>
      }
    >
      {denied ? t.loadDenied : locked ? t.fightStale : known ? t.loadStale : t.loadFailed}
    </Alert>
  );
}
