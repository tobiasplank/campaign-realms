/**
 * Dashboard panel for private journals of campaigns the user left (phase
 * J2): read, export as Markdown or delete them within the 30 days before the
 * nightly job removes them. Entries open in the browser with the user's own
 * keys; references to campaign content show as a placeholder because the
 * campaign keys are gone.
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import IdentityGate from '../identity/IdentityGate';
import type { Identity } from '../../lib/crypto/identity';
import type { OpenPrivateEntry } from '../../lib/journal/store';
import { daysLeft, deleteLeftJournal, leftJournalDocument, openLeftJournal, readableUntil, type LeftJournalSummary } from '../../lib/journal/left';
import { downloadText, exportFileName, journalMarkdown } from '../../lib/journal/export';
import { replaceMentions } from '../../lib/mentions';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/identity';
import '../../i18n/parts/journal';
import type { TranslationDictionary } from '../../i18n/en';

interface LeftJournalsProps {
  userId: string;
  lang: Locale;
  journals: LeftJournalSummary[];
}

/** SRD mentions keep a readable slug; campaign references become a placeholder */
function plainText(text: string, unknown: string): string {
  return replaceMentions(text, (ref) => {
    const srd = /^srd:[a-z]+:([a-z0-9-]+)$/.exec(ref);
    return srd ? srd[1].replace(/-/g, ' ') : unknown;
  });
}

function Journals({ identity, dictionary, lang, journals: initial }: LeftJournalsProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.journal.left;
  const [journals, setJournals] = useState(initial);
  const [open, setOpen] = useState<{ campaignId: string; entries: OpenPrivateEntry[]; unreadable: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }), [lang]);
  const placeholder = t.reference;

  const load = async (campaignId: string) => {
    setBusy(campaignId);
    try {
      return await openLeftJournal(campaignId, identity);
    } catch {
      showToast(t.loadFailed, 'danger');
      return null;
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (campaignId: string) => {
    if (open?.campaignId === campaignId) return setOpen(null);
    const opened = await load(campaignId);
    if (opened) setOpen({ campaignId, ...opened });
  };

  const exportJournal = async (journal: LeftJournalSummary) => {
    const opened = open?.campaignId === journal.campaignId ? open : await load(journal.campaignId);
    if (!opened) return;
    const now = new Date();
    const markdown = journalMarkdown(
      leftJournalDocument(
        opened.entries,
        {
          title: `${journal.title}: ${dictionary.journal.tabs.private}`,
          subtitle: formatMessage(dictionary.journal.export.exportedOn, { date: dateFormat.format(now) }),
          heading: dictionary.journal.tabs.private,
          untitled: dictionary.journal.export.untitled,
          commentsHeading: dictionary.journal.comments.title,
        },
        (text) => plainText(text, placeholder),
      ),
      (iso) => dateFormat.format(new Date(iso)),
    );
    downloadText(exportFileName(dictionary.journal.export.privateFile, journal.title, now), markdown);
  };

  const remove = async (campaignId: string) => {
    setBusy(campaignId);
    try {
      await deleteLeftJournal(campaignId);
      setJournals((list) => list.filter((journal) => journal.campaignId !== campaignId));
      if (open?.campaignId === campaignId) setOpen(null);
      showToast(t.deleted);
    } catch {
      showToast(t.deleteFailed, 'danger');
    } finally {
      setBusy(null);
    }
  };

  if (journals.length === 0) return <p className="text-sm text-fg-muted">{t.empty}</p>;

  const now = new Date();
  return (
    <ul className="space-y-3">
      {journals.map((journal) => {
        const isOpen = open?.campaignId === journal.campaignId;
        return (
          <li key={journal.campaignId} className="rounded-lg border border-line bg-surface p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-serif text-heading truncate">{journal.title}</p>
                <p className="text-xs text-fg-muted">
                  {formatMessage(t.meta, { entries: journal.entries, date: dateFormat.format(readableUntil(journal.leftAt)), days: daysLeft(journal.leftAt, now) })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon={isOpen ? 'chevron-up' : 'book-open'} busy={busy === journal.campaignId && !isOpen} onClick={() => void toggle(journal.campaignId)}>
                  {isOpen ? t.close : t.read}
                </Button>
                <Button size="sm" variant="secondary" icon="download" disabled={busy !== null} onClick={() => void exportJournal(journal)}>
                  {t.export}
                </Button>
                <ConfirmButton variant="danger" icon="trash" confirmLabel={t.deleteConfirm} disabled={busy !== null} onConfirm={() => remove(journal.campaignId)}>
                  {t.delete}
                </ConfirmButton>
              </div>
            </div>
            {isOpen && (
              <div className="space-y-4 border-t border-line-subtle pt-3">
                {open.unreadable > 0 && <p className="text-xs text-warning">{formatMessage(dictionary.journal.unreadable, { count: open.unreadable })}</p>}
                {open.entries.length === 0 && <p className="text-sm text-fg-muted">{t.noEntries}</p>}
                {[...open.entries].reverse().map((entry) => (
                  <article key={entry.id} className="space-y-1">
                    <h4 className="font-serif text-heading">{entry.payload.title || dictionary.journal.export.untitled}</h4>
                    <p className="text-2xs text-fg-faint">{dateFormat.format(new Date(entry.createdAt))}</p>
                    {entry.payload.text && <p className="text-sm text-fg-secondary whitespace-pre-wrap">{plainText(entry.payload.text, placeholder)}</p>}
                  </article>
                ))}
              </div>
            )}
          </li>
        );
      })}
      <li className="flex items-start gap-2 text-xs text-fg-muted">
        <Icon name="info" />
        <span>{t.hint}</span>
      </li>
    </ul>
  );
}

export default function LeftJournals(props: LeftJournalsProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity} compact>
      {(identity) => <Journals {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}
