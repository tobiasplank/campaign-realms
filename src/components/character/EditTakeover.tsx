/**
 * Takes over what a DM role changed on an own character
 * (src/lib/characters/editStore.ts) and asks only where the owner has to
 * decide: they changed the same part since, their text storage has no room
 * for the checkpoint, the character was encrypted anew since, or the edit
 * can't be opened. Shows nothing otherwise. "Later" holds in this tab
 * (editLater.ts).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import { later } from '../base/Later';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/characterEdits';
import type { EditPart } from '../../lib/characters/edits';
import type { Identity } from '../../lib/crypto/identity';
import { putOffEdit } from '../../lib/characters/editLater';
import { declineEdit, isUnsure, takeOverEdit, type EditDecision, type EditQuestion } from '../../lib/characters/editStore';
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

const EditVersions = later(() => import('./EditVersions'), { spinner: true });

export default function EditTakeover({ characterId, campaignId, identity, lang, tell, onDone }: EditTakeoverProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.characterEdits;
  const [question, setQuestion] = useState<EditQuestion | null>(null);
  const [busy, setBusy] = useState(false);
  /** The parts of the question where the DM role's version counts; null: as it was asked */
  const [taken, setTaken] = useState<ReadonlySet<EditPart> | null>(null);
  /** What the owner decided so far: a full storage may be asked about after a conflict */
  const decision = useRef<EditDecision | null>(null);
  const latest = useRef({ tell, onDone });
  latest.current = { tell, onDone };

  const fail = useCallback(
    (err: unknown) => {
      console.error('[characters] Taking over the edit of a DM role failed:', err);
      showToast(isUnsure(err) ? t.unsure : t.failed, 'warning');
      latest.current.onDone(false);
    },
    [t],
  );

  const attempt = useCallback(
    async (decided: EditDecision | null) => {
      // An answer to another edit is none to this one
      decision.current = decided && { ...(decision.current?.edit.id === decided.edit.id && decision.current.edit.revision === decided.edit.revision ? decision.current : {}), ...decided };
      setBusy(true);
      try {
        const outcome = await takeOverEdit(characterId, campaignId, identity, decision.current);
        if (outcome.kind === 'ask') {
          setQuestion(outcome);
          setTaken(null);
          return;
        }
        if (outcome.kind === 'declined') latest.current.tell(t.kept, 'info');
        if (outcome.kind === 'taken') {
          const text = outcome.kept ? t.takenRest : decision.current?.unkept ? t.takenUnkept : t.taken;
          latest.current.tell(formatMessage(text, { name: outcome.author || t.someone }));
        }
        latest.current.onDone(outcome.kind === 'taken' || outcome.kind === 'gone');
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
    void attempt(null);
  }, [attempt]);

  if (!question) return null;
  const name = question.author || t.someone;
  const { edit } = question;
  const putOff = () => {
    putOffEdit(characterId, edit);
    onDone(false);
  };
  const drop = async () => {
    setBusy(true);
    try {
      await declineEdit(characterId, campaignId, edit);
      tell(t.kept, 'info');
      onDone(false);
    } catch (err) {
      fail(err);
    }
  };
  const versions = question.question === 'conflict' || question.question === 'unproven' ? question : null;
  // The state before is kept, so the change is chosen from the start; not where nobody can tell any more whose it is
  const chosen = taken ?? new Set(question.question === 'conflict' ? question.parts : []);
  const toggle = (part: EditPart, on: boolean) => setTaken(new Set([...chosen].filter((other) => other !== part).concat(on ? [part] : [])));
  const decide = () => versions && void attempt({ edit, parts: versions.parts, keep: versions.parts.filter((part) => !chosen.has(part)) });
  const text = () => {
    switch (question.question) {
      case 'conflict':
        return formatMessage(t.conflict, { name });
      case 'unproven':
        return t.unproven;
      case 'storage':
        return t.storage;
      case 'unreadable':
        return t.unreadable;
    }
  };

  return (
    <Dialog
      open
      size={versions ? 'lg' : 'md'}
      title={versions ? t.decideTitle : question.question === 'storage' ? t.storageTitle : t.unreadableTitle}
      onClose={putOff}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button disabled={busy} onClick={putOff}>
            {t.later}
          </Button>
          {versions && (
            <Button variant="primary" busy={busy} onClick={decide}>
              {chosen.size > 0 ? t.take : t.keepMine}
            </Button>
          )}
          {question.question === 'storage' && (
            <Button variant="primary" disabled={busy} onClick={() => void attempt({ edit, unkept: true })}>
              {t.takeAnyway}
            </Button>
          )}
          {question.question === 'unreadable' && (
            <Button variant="danger" disabled={busy} onClick={() => void drop()}>
              {t.discard}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-fg-secondary">{text()}</p>
        {versions && <EditVersions characterId={characterId} campaignId={campaignId} identity={identity} dictionary={dictionary} lang={lang} author={name} parts={versions.parts} mine={versions.mine} theirs={versions.theirs} taken={chosen} onTake={toggle} />}
        {versions && <p className="text-sm text-fg-secondary">{question.question === 'conflict' ? `${t.decideHint} ${t.decideRest}` : t.decideHint}</p>}
      </div>
    </Dialog>
  );
}
