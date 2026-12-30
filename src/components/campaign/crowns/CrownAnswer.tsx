/**
 * The owner's answer to a DM who asks for the gold crown (plan
 * 20261221_plan_next_stage/03_roles.md, section 4). Opens by itself on every
 * page of the campaign and on the dashboard until the owner answered; closed
 * without an answer it stays away for the rest of the browser session and
 * waits above the member list.
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import Dialog from '../../base/Dialog';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/crowns';
import { endCrownRequest, formatDeadline, passCrown, type OwnerCrownRequest } from '../../../lib/campaign/crowns';
import { formatMessage } from '../../../lib/ui/format';
import { shownMessage } from '../../../lib/ui/serverMessage';
import { queueToast, showToast } from '../../../lib/ui/toast';
import { CROWN_CLASS } from './CrownTag';

export function CrownAnswerDialog({ request, lang, onClose, onKept }: { request: OwnerCrownRequest; lang: Locale; onClose: () => void; onKept: () => void }) {
  const dictionary = getTranslations(lang);
  const c = dictionary.crowns;
  const t = c.answer;
  const name = request.requesterName || c.unnamed;
  const values = { name, campaign: request.title, days: request.absentDays, date: formatDeadline(request.dueAt, lang) };
  const [busy, setBusy] = useState<'keep' | 'give' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const answer = async (kind: 'keep' | 'give') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'keep') {
        await endCrownRequest(request.campaignId);
        showToast(formatMessage(t.kept, values));
        onKept();
      } else {
        await passCrown(request.campaignId, request.requesterId, 'dm', false);
        // Menus and pages depend on who the owner is
        queueToast(formatMessage(t.given, values));
        window.location.reload();
      }
    } catch (err) {
      setError(shownMessage(err, c.errors.failed));
      setBusy(null);
    }
  };

  return (
    <Dialog
      open
      title={formatMessage(t.title, values)}
      icon="crown"
      iconClassName={CROWN_CLASS.gold}
      onClose={onClose}
      closeLabel={c.close}
      size="sm"
    >
      <div className="space-y-4 pb-3 text-sm">
        {error && <Alert tone="danger">{error}</Alert>}
        <p>{formatMessage(t.text, values)}</p>
        <p>{t.stay}</p>
        {!request.requesterName && <Alert tone="warning">{dictionary.ui.nameUnread}</Alert>}
        <div className="flex flex-col items-center gap-1 pt-1">
          <Button variant="primary" className="w-full max-w-80" busy={busy === 'keep'} disabled={busy !== null} onClick={() => void answer('keep')}>
            {t.keep}
          </Button>
          <ConfirmButton variant="ghost" confirmLabel={c.pass.confirm} busy={busy === 'give'} disabled={busy !== null || !request.requesterName} onConfirm={() => answer('give')}>
            {formatMessage(t.give, values)}
          </ConfirmButton>
        </div>
      </div>
    </Dialog>
  );
}

const closedKey = (request: OwnerCrownRequest) => `realm:crown-request-closed:${request.campaignId}:${request.dueAt}`;

function wasClosed(request: OwnerCrownRequest): boolean {
  try {
    return window.sessionStorage.getItem(closedKey(request)) !== null;
  } catch {
    // Storage is blocked: show it again rather than never
    return false;
  }
}

/** Shows the waiting requests one after another */
export default function CrownAnswer({ requests, lang }: { requests: OwnerCrownRequest[]; lang: Locale }) {
  const [open, setOpen] = useState(() => requests.filter((request) => !wasClosed(request)));
  const request = open[0];
  if (!request) return null;
  const next = () => setOpen((list) => list.slice(1));
  return (
    <CrownAnswerDialog
      key={request.campaignId}
      request={request}
      lang={lang}
      onKept={next}
      onClose={() => {
        try {
          window.sessionStorage.setItem(closedKey(request), '1');
        } catch (err) {
          console.warn('[crowns] Remembering the closed dialog failed:', err instanceof Error ? err.name : 'unknown');
        }
        next();
      }}
    />
  );
}
