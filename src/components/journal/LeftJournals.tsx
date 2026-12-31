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
import IdentityGate from '../identity/IdentityGate';
import type { Identity } from '../../lib/crypto/identity';
import type { OpenPrivateEntry } from '../../lib/journal/store';
import type { LeftJournalSummary } from '../../lib/journal/left';
import { daysLeft, readableUntil } from '../../lib/journal/leftDays';
import { counted } from '../../lib/ui/counted';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/identity';
import '../../i18n/parts/journal';
import type { TranslationDictionary } from '../../i18n/en';
import '../../styles/start.css';

interface LeftJournalsProps {
  userId: string;
  lang: Locale;
  journals: LeftJournalSummary[];
  /** The characters above already say that the keys are locked */
  told?: boolean;
}

/** What reads, exports and deletes comes with the first press */
const reading = () => import('../../lib/journal/left');

interface OpenedJournal {
  entries: OpenPrivateEntry[];
  unreadable: number;
  plain: (text: string) => string;
}

function JournalName({ journal, t, lang, dateFormat, now }: { journal: LeftJournalSummary; lang: Locale; t: TranslationDictionary['journal']['left']; dateFormat: Intl.DateTimeFormat; now: Date }) {
  return (
    <div className="min-w-0">
      <p className="realm-picture-rows__name">{journal.title}</p>
      <p className="text-2xs text-fg-secondary">
        {[counted(t.entries, journal.entries, lang), formatMessage(t.until, { date: dateFormat.format(readableUntil(journal.leftAt)) }), counted(t.daysLeft, daysLeft(journal.leftAt, now), lang)].join(', ')}
      </p>
    </div>
  );
}

/** While the keys are locked: what is there and until when, without its buttons */
function JournalNames({ dictionary, lang, journals }: Pick<LeftJournalsProps, 'lang' | 'journals'> & { dictionary: TranslationDictionary }) {
  const dateFormat = new Intl.DateTimeFormat(lang, { dateStyle: 'medium' });
  const now = new Date();
  return (
    <ul className="realm-start-journals realm-surface realm-list-rule">
      {journals.map((journal) => (
        <li key={journal.campaignId}>
          <JournalName journal={journal} t={dictionary.journal.left} lang={lang} dateFormat={dateFormat} now={now} />
        </li>
      ))}
    </ul>
  );
}

function Journals({ identity, dictionary, lang, journals: initial }: LeftJournalsProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.journal.left;
  const [journals, setJournals] = useState(initial);
  const [open, setOpen] = useState<({ campaignId: string } & OpenedJournal) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }), [lang]);

  const load = async (campaignId: string): Promise<OpenedJournal | null> => {
    setBusy(campaignId);
    // A part whose loading broke off stays away until the page loads again
    const part = await reading().catch(() => null);
    if (!part) {
      setBusy(null);
      showToast(t.partFailed, 'danger');
      return null;
    }
    const { openLeftJournal, plainText } = part;
    try {
      return { ...(await openLeftJournal(campaignId, identity)), plain: (text) => plainText(text, t.reference) };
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
    const parts = await Promise.all([reading(), import('../../lib/journal/export')]).catch(() => null);
    if (!parts) return showToast(t.partFailed, 'danger');
    const [{ leftJournalDocument }, { downloadText, exportFileName, journalMarkdown }] = parts;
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
        opened.plain,
      ),
      (iso) => dateFormat.format(new Date(iso)),
    );
    downloadText(exportFileName(dictionary.journal.export.privateFile, journal.title, now), markdown);
  };

  const remove = async (campaignId: string) => {
    setBusy(campaignId);
    try {
      const part = await reading().catch(() => null);
      if (!part) return showToast(t.partFailed, 'danger');
      await part.deleteLeftJournal(campaignId);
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
    <div className="space-y-3">
    <ul className="realm-start-journals realm-surface realm-list-rule">
      {journals.map((journal) => {
        const isOpen = open?.campaignId === journal.campaignId;
        return (
          <li key={journal.campaignId} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <JournalName journal={journal} t={t} lang={lang} dateFormat={dateFormat} now={now} />
              <div className="flex flex-wrap gap-x-2">
                <Button size="sm" icon={isOpen ? 'chevron-up' : 'book-open'} busy={busy === journal.campaignId && !isOpen} onClick={() => void toggle(journal.campaignId)}>
                  {isOpen ? t.close : t.read}
                </Button>
                <Button size="sm" icon="download" disabled={busy !== null} onClick={() => void exportJournal(journal)}>
                  {t.export}
                </Button>
                <ConfirmButton size="sm" variant="danger" icon="trash" confirmLabel={t.deleteConfirm} disabled={busy !== null} onConfirm={() => remove(journal.campaignId)}>
                  {t.delete}
                </ConfirmButton>
              </div>
            </div>
            {isOpen && (
              <div className="space-y-4 pb-2">
                {open.unreadable > 0 && <p className="text-xs text-warning">{formatMessage(dictionary.journal.unreadable, { count: open.unreadable })}</p>}
                {open.entries.length === 0 && <p className="text-sm text-fg-muted">{t.noEntries}</p>}
                {[...open.entries].reverse().map((entry) => (
                  <article key={entry.id} className="space-y-1">
                    <h3 className="font-serif text-xl text-heading">{entry.payload.title || dictionary.journal.export.untitled}</h3>
                    <p className="text-2xs text-fg-secondary">{dateFormat.format(new Date(entry.createdAt))}</p>
                    {entry.payload.text && <p className="text-sm text-fg-secondary whitespace-pre-wrap">{open.plain(entry.payload.text)}</p>}
                  </article>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
    <p className="text-2xs text-fg-secondary">{t.hint}</p>
    </div>
  );
}

export default function LeftJournals(props: LeftJournalsProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity} compact quiet locked={props.told ? <JournalNames dictionary={dictionary} lang={props.lang} journals={props.journals} /> : undefined}>
      {(identity) => <Journals {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}
