/**
 * Text of a stored planning entry, edited live with the other DM roles
 * (phase R): avatars of the people editing the same entry, their carets in
 * the text, and the shared Yjs document behind the editor.
 */
import { useEffect, useMemo } from 'react';
import Icon from '../base/Icon';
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

  if (live.start === 'pending') {
    return (
      <div className="flex min-h-64 items-center justify-center gap-2 rounded-lg border border-line bg-surface-sunken text-sm text-fg-muted" role="status">
        <Icon name="loader" className="animate-spin" />
        {liveLabels.connecting}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {people.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-2xs text-fg-muted">{liveLabels.editingNow}</span>
          <div className="flex -space-x-1.5">
            {people.map((id) => {
              const editor = editors.find((item) => item.id === id) ?? null;
              return <Avatar key={id} editor={editor} slot={collabColorIndex(id)} label={formatMessage(liveLabels.editing, { name: editor?.name || liveLabels.someone })} />;
            })}
          </div>
          <span className="text-2xs text-fg-muted">{liveLabels.sharedText}</span>
        </div>
      )}
      {live.status === 'offline' && <p className="text-2xs text-fg-muted">{liveLabels.offline}</p>}
      <PlanTextEditor {...editorProps} live={{ doc: live.doc, awareness: live.awareness, start: live.start, user }} />
    </div>
  );
}
