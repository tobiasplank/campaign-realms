/**
 * Text of a stored planning entry, edited live with the other DM roles
 * (phase R): avatars of the people editing the same entry, their carets in
 * the text, and the shared Yjs document behind the editor.
 */
import { useEffect, useMemo } from 'react';
import Alert from '../base/Alert';
import CollabAvatars from '../base/CollabAvatars';
import { LoadingNote } from '../base/Placeholder';
import PlanTextEditor, { type PlanTextEditorProps } from './PlanTextEditor';
import type { LiveSession } from '../../lib/planning/liveSave';
import { usePlanLive } from './usePlanLive';
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { collabColorIndex, type LiveEditor } from '../../lib/realtime/live';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/writing.css';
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

  // One picture per person, even with several open forms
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
          <CollabAvatars people={people} editors={editors} label={liveLabels.editing} someone={liveLabels.someone} />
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
