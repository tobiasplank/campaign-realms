/**
 * Text of a stored planning entry, edited live with the other DM roles
 * (phase R): avatars of the people editing the same entry, their carets in
 * the text, and the shared Yjs document behind the editor.
 */
import { useEffect, useMemo } from 'react';
import Alert from '../base/Alert';
import { LoadingNote } from '../base/Placeholder';
import PlanTextEditor, { type PlanTextEditorProps } from './PlanTextEditor';
import type { LiveSession } from '../../lib/planning/liveSave';
import { usePlanLive } from './usePlanLive';
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { collabColorIndex } from '../../lib/planning/live';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/writing.css';
import styles from '../../styles/collab.late.css?url';

export { styles };

export interface PlanEditor {
  id: string;
  name: string;
  avatarUrl: string | null;
}

type Props = Omit<PlanTextEditorProps, 'live'> & {
  campaignId: string;
  entryId: string;
  keys: CampaignKeys;
  userId: string;
  editors: readonly PlanEditor[];
  labels: PlanTextEditorProps['labels'];
  liveLabels: TranslationDictionary['planning']['live'];
  /** The stored version the form opened */
  revision: number;
  /** Gets what the form asks while it saves; null once the text is gone */
  onSession: (session: LiveSession | null) => void;
};

function Avatar({ editor, slot, label }: { editor: PlanEditor | null; slot: number; label: string }) {
  const initials = (editor?.name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <span className={`realm-collab-avatar realm-collab-slot-${slot}`} title={label} aria-label={label} role="img">
      {editor?.avatarUrl ? <img src={editor.avatarUrl} alt="" /> : initials || '?'}
    </span>
  );
}

export default function LivePlanText({ campaignId, entryId, revision, keys, userId, editors, liveLabels, onSession, ...editorProps }: Props) {
  const self = editors.find((editor) => editor.id === userId);
  const user = useMemo(() => ({ name: self?.name || liveLabels.someone, slot: collabColorIndex(userId) }), [self?.name, liveLabels.someone, userId]);
  const live = usePlanLive({ campaignId, entryId, revision, keys, user });

  const { session } = live;
  useEffect(() => {
    onSession(session);
    return () => onSession(null);
  }, [session, onSession]);

  // One avatar per person, even with several open forms
  const people = [...new Set(live.peers.map((peer) => peer.userId))];

  const nameOf = (id: string) => editors.find((editor) => editor.id === id)?.name || liveLabels.someone;

  if (live.start === 'pending') {
    return (
      <LoadingNote>{liveLabels.connecting}</LoadingNote>
    );
  }

  return (
    <div className="space-y-2">
      {people.length > 0 && (
        <div className="flex items-center gap-3">
          <div className="flex -space-x-1.5">
            {people.map((id) => {
              const editor = editors.find((item) => item.id === id) ?? null;
              return <Avatar key={id} editor={editor} slot={collabColorIndex(id)} label={formatMessage(liveLabels.editing, { name: nameOf(id) })} />;
            })}
          </div>
          <span>
            <b className="font-semibold">{formatMessage(people.length === 1 ? liveLabels.writingWith : liveLabels.writingWithMany, { names: new Intl.ListFormat(document.documentElement.lang).format(people.map(nameOf)) })}</b>
            <span className="block text-2xs text-fg-secondary">{liveLabels.sharedText}</span>
          </span>
        </div>
      )}
      {live.status === 'offline' && (
        <Alert tone="warning" title={liveLabels.offlineTitle}>
          {liveLabels.offline}
        </Alert>
      )}
      <PlanTextEditor {...editorProps} live={{ doc: live.doc, awareness: live.awareness, start: live.start, user }} />
    </div>
  );
}
