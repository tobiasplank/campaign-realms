/**
 * Someone else changed the entry while this member edited it (phase P4 of the
 * codex): nothing is replaced until the member decides. The newer version
 * opens in a tab of its own, so the typed text stays.
 */
import Alert from '../base/Alert';
import type { OpenWikiItem } from '../../lib/wiki/store';
import { routeQuery, type CodexLabels } from './shared';

interface ChangedNoticeProps {
  t: CodexLabels;
  /** The entry as it is stored now; null when it is gone */
  latest: OpenWikiItem | null;
  /** Whether the own version may take its place */
  replaceable: boolean;
}

export default function ChangedNotice({ t, latest, replaceable }: ChangedNoticeProps) {
  return (
    <div className="space-y-1">
      <Alert tone="warning" icon="info" title={t.changed.title}>
        {latest ? (replaceable ? t.changed.text : t.changed.carryOver) : replaceable ? t.changed.deleted : t.changed.gone}
      </Alert>
      {latest && (
        <a className="realm-btn realm-btn--ghost realm-btn--md -ml-2" href={routeQuery({ page: 'entry', code: latest.code })} target="_blank" rel="noopener">
          {t.changed.view}
        </a>
      )}
    </div>
  );
}
