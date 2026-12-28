/**
 * Takes over what a DM role changed on an own character
 * (src/lib/characters/editStore.ts) and asks only where the owner has to
 * decide: they changed the same part since, their text storage has no room
 * for the checkpoint, or the edit can't be opened. Shows nothing otherwise.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/characterEdits';
import type { Identity } from '../../lib/crypto/identity';
import { declineEdit, takeOverEdit, type EditDecision, type EditOutcome } from '../../lib/characters/editStore';
import type { AlertTone } from '../../lib/ui/alert';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

export interface EditTakeoverProps {
  characterId: string;
  campaignId: string;
  identity: Identity;
  lang: Locale;
  /** How the result is told: a toast now, or on the page loaded next */
  tell: (message: string, tone?: AlertTone) => void;
  /** `changed`: the character reads differently than when the page was loaded */
  onDone: (changed: boolean) => void;
}

type Question = Extract<EditOutcome, { kind: 'ask' | 'unreadable' }>;

export default function EditTakeover({ characterId, campaignId, identity, lang, tell, onDone }: EditTakeoverProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.characterEdits;
  const [question, setQuestion] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);
  /** What the owner decided so far: a full storage may be asked about after a conflict */
  const decision = useRef<EditDecision>({});
  const latest = useRef({ tell, onDone });
  latest.current = { tell, onDone };

  const fail = useCallback(
    (err: unknown) => {
      console.error('[characters] Taking over the edit of a DM role failed:', err);
      showToast(t.failed, 'warning');
      latest.current.onDone(false);
    },
    [t],
  );

  const attempt = useCallback(
    async (more: EditDecision) => {
      decision.current = { ...decision.current, ...more };
      setBusy(true);
      try {
        const outcome = await takeOverEdit(characterId, campaignId, identity, decision.current);
        if (outcome.kind === 'ask' || outcome.kind === 'unreadable') {
          setQuestion(outcome);
          return;
        }
        if (outcome.kind === 'taken') latest.current.tell(formatMessage(decision.current.unkept ? t.takenUnkept : t.taken, { name: outcome.author || t.someone }));
        latest.current.onDone(outcome.kind !== 'none');
      } catch (err) {
        fail(err);
      } finally {
        setBusy(false);
      }
    },
    [characterId, campaignId, identity, t, fail],
  );
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void attempt({});
  }, [attempt]);

  if (!question) return null;
  const name = question.author || t.someone;
  const later = () => onDone(false);
  const drop = async () => {
    setBusy(true);
    try {
      await declineEdit(characterId, question.revision);
      tell(t.kept, 'info');
      onDone(false);
    } catch (err) {
      fail(err);
    }
  };
  const conflict = question.kind === 'ask' && question.question === 'conflict';
  const text = conflict
    ? formatMessage(t.conflict, { parts: new Intl.ListFormat(lang, { type: 'conjunction' }).format(question.parts.map((part) => t.parts[part])) })
    : question.kind === 'ask'
      ? t.storage
      : t.unreadable;

  return (
    <Dialog
      open
      title={formatMessage(t.title, { name })}
      icon="pencil"
      onClose={later}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={later}>
            {t.later}
          </Button>
          {conflict && (
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void attempt({ conflicts: 'mine' })}>
              {t.keepMine}
            </Button>
          )}
          {conflict && (
            <Button variant="primary" size="sm" disabled={busy} onClick={() => void attempt({ conflicts: 'theirs' })}>
              {formatMessage(t.takeTheirs, { name })}
            </Button>
          )}
          {question.kind === 'ask' && !conflict && (
            <Button variant="primary" size="sm" disabled={busy} onClick={() => void attempt({ unkept: true })}>
              {t.takeAnyway}
            </Button>
          )}
          {question.kind === 'unreadable' && (
            <Button variant="primary" size="sm" disabled={busy} onClick={() => void drop()}>
              {t.discard}
            </Button>
          )}
        </>
      }
    >
      <p className="text-sm text-fg-secondary">{text}</p>
    </Dialog>
  );
}
