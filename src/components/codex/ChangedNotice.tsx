/**
 * Someone else changed the entry while this member edited it (phase P4 of the
 * codex): nothing is replaced until the member decides. The newer version
 * opens in a tab of its own, so the typed text stays.
 */
import Alert from '../base/Alert';
import Button from '../base/Button';
import type { OpenWikiItem } from '../../lib/wiki/store';
import { routeQuery, type CodexLabels } from './shared';

interface ChangedNoticeProps {
  t: CodexLabels;
  /** The entry as it is stored now; null when it is gone */
  latest: OpenWikiItem | null;
  busy: boolean;
  onReplace: () => void;
}

export default function ChangedNotice({ t, latest, busy, onReplace }: ChangedNoticeProps) {
  return (
    <div className="space-y-3">
      <Alert tone="warning">{t.changed.text}</Alert>
      <div className="flex flex-wrap gap-2">
        {latest && (
          <a className="realm-btn realm-btn--secondary realm-btn--sm" href={routeQuery({ page: 'entry', code: latest.code })} target="_blank" rel="noopener">
            {t.changed.view}
          </a>
        )}
        <Button type="button" size="sm" icon="save" onClick={onReplace} disabled={busy}>
          {t.changed.replace}
        </Button>
      </div>
    </div>
  );
}
