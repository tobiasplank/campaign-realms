/**
 * Comments below an entry of the party's journal: what was said, by whom and
 * how long ago, and the field to say something oneself. Who wrote a comment
 * and DM roles may delete it.
 */
import { useState } from 'react';
import ActionMenu from '../base/ActionMenu';
import Alert from '../base/Alert';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import MentionField from '../mentions/MentionField';
import { MentionText } from '../mentions/mentions';
import '../../i18n/parts/journal';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { JOURNAL_LIMITS } from '../../lib/journal/entry';
import type { OpenJournalComment } from '../../lib/journal/store';
import { ago } from '../../lib/ui/ago';
import { formatMessage } from '../../lib/ui/format';
import FormerNote from '../campaign/former/FormerNote';
import { getTranslations } from '../../i18n';
import '../../i18n/parts/base';
import '../../styles/campaign.css';

interface JournalCommentsProps {
  t: TranslationDictionary['journal'];
  lang: Locale;
  comments: OpenJournalComment[];
  userId: string;
  isDm: boolean;
  memberNames: ReadonlyMap<string, string>;
  onSubmit: (text: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export default function JournalComments(props: JournalCommentsProps) {
  const { t } = props;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmation = useConfirmation(t.form.cancel);

  const submit = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await props.onSubmit(text);
      setText('');
    } catch (err) {
      setError(err instanceof ContentRequestError && err.status === 429 ? t.comments.rateLimited : t.comments.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      <h3 className="realm-section-title">
        {t.comments.title}
        {props.comments.length > 0 && <span>{props.comments.length}</span>}
      </h3>
      {props.comments.length > 0 && (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {props.comments.map((comment) => {
            const name = (comment.record.creatorId && props.memberNames.get(comment.record.creatorId)) || comment.record.author?.name || getTranslations(props.lang).ui.formerMember;
            return (
              <li key={comment.id} className="flex-wrap">
                <div className="min-w-0 flex-1">
                  <MentionText text={comment.payload.text} className="text-fg" />
                  <p className="realm-picture-rows__detail">{`${name}, ${ago(props.lang, comment.record.createdAt)}`}</p>
                </div>
                {(comment.record.creatorId === props.userId || props.isDm) && (
                  <ActionMenu
                    label={formatMessage(t.comments.actions, { name })}
                    items={[{ id: 'delete', label: t.entry.delete, icon: 'trash', tone: 'danger', onSelect: () => confirmation.ask({ key: comment.id, text: t.comments.deleteQuestion, label: t.entry.delete, run: () => props.onDelete(comment.id) }) }]}
                  />
                )}
                <FormerNote rows={[comment.handle]} isDm={props.isDm} className="w-full" />
                {confirmation.bar(comment.id)}
              </li>
            );
          })}
        </ul>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      <div>
        <MentionField waits label={t.comments.field} value={text} onChange={setText} maxLength={JOURNAL_LIMITS.comment} compact />
        <div className="mt-1 flex justify-end">
          <Button variant="ghost" icon="send" busy={busy} disabled={!text.trim()} onClick={() => void submit()}>
            {t.comments.submit}
          </Button>
        </div>
      </div>
    </section>
  );
}
