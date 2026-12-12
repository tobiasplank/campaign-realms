/**
 * Comments under a codex entry (phase P4c). Every member writes comments for
 * everyone who reads the entry, for DM roles only, or for one of their
 * parties. DM roles read all comments and may delete any; authors edit and
 * delete their own.
 */
import { useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { ContentRequestError } from '../../lib/campaignContent/client';
import type { Identity } from '../../lib/crypto/identity';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { WIKI_COMMENT_LIMITS, type OpenWikiComment, type WikiCommentAudience } from '../../lib/wiki/comments';
import { deleteWikiComment, saveWikiComment } from '../../lib/wiki/commentStore';
import type { AudienceOption } from './AudiencePicker';
import type { CodexLabels } from './shared';

interface WikiCommentsProps {
  t: CodexLabels;
  lang: string;
  campaignId: string;
  entryId: string;
  keys: CampaignKeys;
  identity: Identity;
  isDm: boolean;
  /** Comments of this entry, oldest first */
  comments: OpenWikiComment[];
  /** Parties the writer may address */
  parties: AudienceOption[];
  /** Names of all parties the reader knows */
  partyNames: ReadonlyMap<string, string>;
  onChanged: () => Promise<void>;
}

function errorText(err: unknown, t: CodexLabels['comments']): string {
  if (err instanceof ContentRequestError && err.status === 429) return t.rateLimited;
  return t.failed;
}

function CommentForm({
  t,
  initial,
  initialAudience,
  parties,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  t: CodexLabels['comments'];
  initial: string;
  initialAudience: WikiCommentAudience;
  parties: AudienceOption[];
  submitLabel: string;
  onSubmit: (text: string, audience: WikiCommentAudience) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [text, setText] = useState(initial);
  const [audience, setAudience] = useState<WikiCommentAudience>(initialAudience);
  const [busy, setBusy] = useState(false);
  const options = [
    { value: 'all', label: t.everyone },
    { value: 'dm', label: t.dmOnly },
    ...parties.map((party) => ({ value: `p:${party.id}`, label: formatMessage(t.party, { name: party.name }) })),
  ];
  // An edited comment may name a party the author left; keep it selectable
  if (!options.some((option) => option.value === audience)) options.push({ value: audience, label: formatMessage(t.party, { name: '?' }) });

  const submit = async () => {
    setBusy(true);
    const done = await onSubmit(text, audience);
    setBusy(false);
    if (done && !onCancel) setText('');
  };
  return (
    <div className="space-y-3">
      <TextField label={t.label} value={text} onChange={setText} rows={3} maxLength={WIKI_COMMENT_LIMITS.text} placeholder={t.placeholder} />
      <div className="flex flex-wrap items-end gap-3">
        <SelectField label={t.audience} value={audience} options={options} onChange={(value) => setAudience(value as WikiCommentAudience)} className="min-w-56" />
        <div className="flex gap-2">
          {onCancel && (
            <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
              {t.cancel}
            </Button>
          )}
          <Button variant="primary" size="sm" icon="send" onClick={() => void submit()} busy={busy} disabled={!text.trim()}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function WikiComments({ t: labels, lang, campaignId, entryId, keys, identity, isDm, comments, parties, partyNames, onChanged }: WikiCommentsProps) {
  const t = labels.comments;
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const audienceLabel = (audience: WikiCommentAudience) => {
    if (audience === 'all') return null;
    if (audience === 'dm') return t.dmOnly;
    return formatMessage(t.party, { name: partyNames.get(audience.slice(2)) ?? labels.audience.unknown });
  };

  const save = async (text: string, audience: WikiCommentAudience, previous: OpenWikiComment | null) => {
    setError(null);
    try {
      await saveWikiComment({ campaignId, entryId, text, audience, previous }, keys, identity);
      showToast(previous ? t.saved : t.posted);
      setEditing(null);
      await onChanged();
      return true;
    } catch (err) {
      console.error('[codex] Saving a comment failed:', err);
      setError(errorText(err, t));
      return false;
    }
  };

  const remove = async (comment: OpenWikiComment) => {
    setError(null);
    try {
      await deleteWikiComment(campaignId, comment);
      showToast(t.removed);
      await onChanged();
    } catch (err) {
      console.error('[codex] Deleting a comment failed:', err);
      setError(t.failed);
    }
  };

  return (
    <section className="space-y-4 border-t border-line-subtle pt-6" aria-labelledby={`comments-${entryId}`}>
      <h3 id={`comments-${entryId}`} className="flex items-center gap-2 font-serif text-lg font-semibold text-heading">
        <Icon name="message-square" />
        {t.title}
        {comments.length > 0 && <span className="text-sm font-normal text-fg-muted">({comments.length})</span>}
      </h3>
      {comments.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.empty}</p>
      ) : (
        <ol className="space-y-3">
          {comments.map((comment) => {
            const own = comment.record.creatorId === identity.userId;
            const label = audienceLabel(comment.payload.audience);
            const created = new Date(comment.record.createdAt);
            const edited = comment.handle.revision > 1;
            return (
              <li key={comment.id} className="rounded-lg border border-line-subtle bg-surface px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
                  <span className="font-semibold text-fg-secondary">{comment.record.author?.name ?? t.unknownAuthor}</span>
                  <time dateTime={comment.record.createdAt}>{created.toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })}</time>
                  {edited && <span>({t.edited})</span>}
                  {label && <Tag variant="gold">{label}</Tag>}
                  {(own || isDm) && editing !== comment.id && (
                    <span className="ml-auto flex gap-1">
                      {own && (
                        <Button variant="ghost" size="sm" icon="pencil" onClick={() => setEditing(comment.id)}>
                          {t.edit}
                        </Button>
                      )}
                      <ConfirmButton icon="trash" confirmLabel={t.removeConfirm} onConfirm={() => remove(comment)} ariaLabel={t.remove}>
                        <span className="sr-only">{t.remove}</span>
                      </ConfirmButton>
                    </span>
                  )}
                </div>
                {editing === comment.id ? (
                  <div className="mt-3">
                    <CommentForm
                      t={t}
                      initial={comment.payload.text}
                      initialAudience={comment.payload.audience}
                      parties={parties}
                      submitLabel={t.save}
                      onSubmit={(text, audience) => save(text, audience, comment)}
                      onCancel={() => setEditing(null)}
                    />
                  </div>
                ) : (
                  <p className="mt-2 whitespace-pre-line text-sm text-fg">{comment.payload.text}</p>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {editing === null && (
        <div className="space-y-2 rounded-lg border border-line-subtle bg-surface-sunken p-4">
          <CommentForm t={t} initial="" initialAudience="all" parties={parties} submitLabel={t.send} onSubmit={(text, audience) => save(text, audience, null)} />
          {!isDm && <p className="text-2xs text-fg-muted">{t.dmHint}</p>}
        </div>
      )}
    </section>
  );
}
