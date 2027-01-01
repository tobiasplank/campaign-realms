/**
 * Comments under a wiki entry (phase P4c). Every member writes comments for
 * everyone who reads the entry, for DM roles only, or for one of their
 * parties. DM roles read all comments and may delete any; authors edit and
 * delete their own.
 */
import { useEffect, useState } from 'react';
import ActionMenu from '../base/ActionMenu';
import Alert from '../base/Alert';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { ContentRequestError } from '../../lib/campaignContent/client';
import type { Identity } from '../../lib/crypto/identity';
import { ago } from '../../lib/ui/ago';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { WIKI_COMMENT_LIMITS, type OpenWikiComment, type WikiCommentAudience } from '../../lib/wiki/comments';
import { deleteWikiComment, saveWikiComment } from '../../lib/wiki/commentStore';
import type { AudienceOption } from './AudiencePicker';
import type { CodexLabels } from './shared';
import FormerNote from '../campaign/former/FormerNote';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../styles/campaign.css';

interface WikiCommentsProps {
  t: CodexLabels;
  lang: Locale;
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
  /** The entry while a comment on it is begun and not sent, else null */
  onDraft: (entryId: string | null) => void;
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
  onDraft,
}: {
  t: CodexLabels['comments'];
  initial: string;
  initialAudience: WikiCommentAudience;
  parties: AudienceOption[];
  submitLabel: string;
  onSubmit: (text: string, audience: WikiCommentAudience) => Promise<boolean>;
  onCancel?: () => void;
  onDraft: (begun: boolean) => void;
}) {
  const [text, setText] = useState(initial);
  const [audience, setAudience] = useState<WikiCommentAudience>(initialAudience);
  const [busy, setBusy] = useState(false);
  const begun = text.trim() !== initial.trim();
  useEffect(() => {
    if (!begun) return;
    onDraft(true);
    return () => onDraft(false);
  }, [begun, onDraft]);
  const options: { value: WikiCommentAudience; label: string }[] = [
    { value: 'all', label: t.everyone },
    { value: 'dm', label: t.dmOnly },
    ...parties.map((party) => ({ value: `p:${party.id}` as const, label: formatMessage(t.party, { name: party.name }) })),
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
      <TextField label={t.label} value={text} onChange={setText} rows={2} maxLength={WIKI_COMMENT_LIMITS.text} placeholder={t.placeholder} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SelectField label={t.audience} value={audience} options={options} onChange={setAudience} className="min-w-0 flex-1 basis-56" />
        <div className="ml-auto flex flex-wrap gap-2">
          {onCancel && (
            <Button variant="ghost" onClick={onCancel} disabled={busy}>
              {t.cancel}
            </Button>
          )}
          <Button variant="ghost" icon={onCancel ? 'check' : 'send'} onClick={() => void submit()} busy={busy} disabled={!text.trim()}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function WikiComments({ t: labels, lang, campaignId, entryId, keys, identity, isDm, comments, parties, partyNames, onChanged, onDraft }: WikiCommentsProps) {
  const t = labels.comments;
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [freshBegun, setFreshBegun] = useState(false);
  const [editBegun, setEditBegun] = useState(false);
  const begun = freshBegun || editBegun;
  useEffect(() => {
    if (!begun) return;
    onDraft(entryId);
    return () => onDraft(null);
  }, [begun, entryId, onDraft]);
  const confirmation = useConfirmation(t.cancel);

  /** Who reads a comment not everyone does: "for the Night Watch" */
  const readers = (audience: WikiCommentAudience) =>
    audience === 'all' ? null : audience === 'dm' ? labels.list.dmOnly : formatMessage(t.forParty, { name: partyNames.get(audience.slice(2)) ?? labels.audience.unknown });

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
    <section className="space-y-4">
      <h3 className="realm-section-title">
        {t.title}
        {comments.length > 0 && <span>{comments.length}</span>}
      </h3>
      {comments.length > 0 && (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {comments.map((comment) => {
            const own = comment.record.creatorId === identity.userId;
            const name = own ? t.you : (comment.record.author?.name || getTranslations(lang).ui.formerMember);
            const about = [name, ago(lang, comment.record.createdAt), comment.handle.revision > 1 && t.edited, readers(comment.payload.audience)].filter(Boolean).join(', ');
            if (editing === comment.id)
              return (
                <li key={comment.id}>
                  <div className="min-w-0 flex-1">
                    <CommentForm t={t} initial={comment.payload.text} initialAudience={comment.payload.audience} parties={parties} submitLabel={t.save} onSubmit={(text, audience) => save(text, audience, comment)} onCancel={() => setEditing(null)} onDraft={setEditBegun} />
                  </div>
                </li>
              );
            return (
              <li key={comment.id} className="flex-wrap">
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-line [overflow-wrap:anywhere]">{comment.payload.text}</p>
                  <p className="realm-picture-rows__detail">{about}</p>
                </div>
                {(own || isDm) && (
                  <ActionMenu
                    label={formatMessage(t.actions, { name })}
                    items={[
                      ...(own ? [{ id: 'edit', label: t.edit, icon: 'pencil' as const, onSelect: () => setEditing(comment.id) }] : []),
                      { id: 'delete', label: t.removeShort, icon: 'trash', tone: 'danger', onSelect: () => confirmation.ask({ key: comment.id, text: t.removeQuestion, label: t.removeShort, run: () => remove(comment) }) },
                    ]}
                  />
                )}
                <FormerNote rows={[comment.handle]} isDm={isDm} className="w-full" />
                {confirmation.bar(comment.id)}
              </li>
            );
          })}
        </ul>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {/* Stays, so a comment begun before another one is edited is not lost */}
      <div hidden={editing !== null}>
        <div className="space-y-2">
          <CommentForm t={t} initial="" initialAudience="all" parties={parties} submitLabel={t.send} onSubmit={(text, audience) => save(text, audience, null)} onDraft={setFreshBegun} />
          {!isDm && <p className="text-2xs text-fg-secondary">{t.dmHint}</p>}
        </div>
      </div>
    </section>
  );
}
