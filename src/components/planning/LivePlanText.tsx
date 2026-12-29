/**
 * Text of a stored planning entry, edited live with the other DM roles
 * (phase R): avatars of the people editing the same entry, their carets in
 * the text, and the shared Yjs document behind the editor.
 */
import { useEffect, useMemo } from 'react';
import CollabAvatars from '../base/CollabAvatars';
import Icon from '../base/Icon';
import PlanTextEditor, { type PlanTextEditorProps } from './PlanTextEditor';
import type { LiveSession } from '../../lib/planning/liveSave';
import { usePlanLive } from './usePlanLive';
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { collabColorIndex, type LiveEditor } from '../../lib/realtime/live';
import styles from '../../styles/collab.late.css?url';

export { styles };

type Props = Omit<PlanTextEditorProps, 'live'> & {
  campaignId: string;
  entryId: string;
  keys: CampaignKeys;
  userId: string;
  editors: readonly LiveEditor[];
  labels: PlanTextEditorProps['labels'];
  liveLabels: TranslationDictionary['planning']['live'];
  /** The stored version the form opened */
  revision: number;
  /** Gets what the form asks while it saves; null once the text is gone */
  onSession: (session: LiveSession | null) => void;
};

export default function LivePlanText({ campaignId, entryId, revision, keys, userId, editors, liveLabels, onSession, ...editorProps }: Props) {
  const self = editors.find((editor) => editor.id === userId);
  const user = useMemo(() => ({ name: self?.name || liveLabels.someone, slot: collabColorIndex(userId) }), [self?.name, liveLabels.someone, userId]);
  const live = usePlanLive({ campaignId, entryId, revision, keys, user });

  const { session } = live;
  useEffect(() => {
    onSession(session);
    return () => onSession(null);
  }, [session, onSession]);

  const people = live.peers.map((peer) => peer.userId);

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
          <CollabAvatars people={people} editors={editors} label={liveLabels.editing} someone={liveLabels.someone} />
          <span className="text-2xs text-fg-muted">{liveLabels.sharedText}</span>
        </div>
      )}
      {live.status === 'offline' && <p className="text-2xs text-fg-muted">{liveLabels.offline}</p>}
      <PlanTextEditor {...editorProps} live={{ doc: live.doc, awareness: live.awareness, start: live.start, user }} />
    </div>
  );
}
