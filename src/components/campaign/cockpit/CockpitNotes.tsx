/**
 * Quick notes in the cockpit (phase N, journal module): typed like a chat,
 * every note becomes a bullet in one of the member's private journal
 * entries. During a running session all notes go into the entry of that
 * session; outside one into the entry of the day. Entries are sealed with
 * the member's own key (src/lib/journal/privateCrypto.ts); editing and
 * deleting happen in the journal.
 *
 * The free-text notes this block held before (private row kind 'notes', and
 * the older localStorage notes) move into a private entry once.
 *
 * Mentions added in the journal render as names (audit WP-18): the names of
 * places, quests and SRD entries load only when a shown bullet mentions one.
 * Character names need the roster, which the cockpit does not hold; they show
 * as unknown here and resolve in the journal.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { mentionedRefs } from '../../../lib/mentions';
import { formatMessage } from '../../../lib/ui/format';
import { MentionProvider, MentionText, useMentionDirectory } from '../../mentions/mentions';
import { useWorldGraph } from '../../world/useWorldGraph';
import { onIdentityUnlocked } from '../../../lib/realtime/events';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { QUICK_NOTE_MAX, bulletsOf } from '../../../lib/journal/entry';
import { JournalError, addQuickNote, loadQuickNotes, type QuickNotesState, type QuickNotesTitles } from '../../../lib/journal/store';
import { showToast } from '../../../lib/ui/toast';
import Icon from '../../base/Icon';
import '../../../styles/campaign.css';
import '../../../styles/writing.css';

const LEGACY_KEY = 'realm_dm_quick_notes';
/** Bullets shown in the block */
const SHOWN = 8;
const TABLES = ['campaign_sessions'] as const;

export interface CockpitNotesLabels {
  placeholder: string;
  send: string;
  failed: string;
  full: string;
  locked: string;
  loading: string;
  empty: string;
  /** Where notes go: "{title}" */
  target: string;
  sessionTarget: string;
  dayTarget: string;
  openJournal: string;
  migrated: string;
  /** Entry titles with "{date}" */
  sessionTitle: string;
  dayTitle: string;
  earlierTitle: string;
}

interface CockpitNotesProps {
  userId: string;
  campaignId: string;
  lang: Locale;
  journalHref?: string;
  labels: CockpitNotesLabels;
}

const NO_RECORDS: [] = [];
const NO_NAMES: ReadonlyMap<string, string> = new Map();

/** The shown bullets, with mentions as chips */
function NoteBullets({ bullets, campaignId, identity, lang }: { bullets: readonly string[]; campaignId: string; identity: Identity; lang: Locale }) {
  const dictionary = getTranslations(lang);
  const mentions = useMemo(() => bullets.some((bullet) => mentionedRefs(bullet).size > 0), [bullets]);
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  useEffect(() => {
    if (!mentions || keys) return;
    let active = true;
    ensureCampaignKeys(campaignId, identity)
      .then((loaded) => active && setKeys(loaded))
      .catch((err) => console.error('[cockpit-notes] Opening the campaign keys for names failed:', err));
    return () => {
      active = false;
    };
  }, [mentions, keys, campaignId, identity]);
  const world = useWorldGraph(campaignId, keys, identity, lang);
  const directory = useMentionDirectory({
    campaignId,
    keys,
    identity,
    lang,
    dictionary,
    records: NO_RECORDS,
    graph: world.graph,
    quests: keys !== null,
    codexHref: null,
    questsHref: null,
    characterNames: NO_NAMES,
  });
  return (
    <MentionProvider value={directory}>
      {bullets.map((bullet, index) => (
        <li key={`${index}-${bullet}`} className="flex gap-1.5">
          <span aria-hidden="true" className="text-fg-faint">
            -
          </span>
          <MentionText text={bullet} className="min-w-0 break-words" />
        </li>
      ))}
    </MentionProvider>
  );
}

export default function CockpitNotes({ userId, campaignId, lang, journalHref, labels }: CockpitNotesProps) {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [state, setState] = useState<QuickNotesState | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const list = useRef<HTMLUListElement | null>(null);

  const titles = useMemo<QuickNotesTitles>(() => {
    const date = (value: Date) => new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(value);
    return {
      session: (startedAt) => labels.sessionTitle.replace('{date}', date(new Date(startedAt))),
      day: (now) => labels.dayTitle.replace('{date}', date(now)),
      earlier: labels.earlierTitle,
    };
  }, [lang, labels.sessionTitle, labels.dayTitle, labels.earlierTitle]);

  const checkIdentity = useCallback(() => {
    void loadIdentityState(userId).then((result) => {
      if (result.state === 'unlocked') setIdentity(result.identity);
    });
  }, [userId]);
  useEffect(() => {
    checkIdentity();
    return onIdentityUnlocked(checkIdentity);
  }, [checkIdentity]);

  const load = useCallback(async () => {
    if (!identity) return;
    let legacy = '';
    try {
      legacy = window.localStorage.getItem(LEGACY_KEY) ?? '';
    } catch {
      // Storage unavailable: there are no old local notes to move
    }
    try {
      const result = await loadQuickNotes(campaignId, identity, titles, legacy);
      setState(result.state);
      setFailed(false);
      if (legacy) {
        try {
          window.localStorage.removeItem(LEGACY_KEY);
        } catch {
          // Storage unavailable: the old notes were moved, removing them can wait
        }
      }
      if (result.migrated) showToast(labels.migrated);
    } catch (err) {
      console.error('[cockpit-notes] Loading the notes failed:', err);
      setFailed(true);
    }
  }, [campaignId, identity, titles, labels.migrated]);

  useEffect(() => {
    void load();
  }, [load]);

  // A session started or ended: notes go elsewhere now
  useRealtime(identity ? campaignId : null, TABLES, () => void load());

  const bullets = useMemo(() => bulletsOf(state?.entry?.payload.text ?? '').slice(-SHOWN), [state]);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [bullets]);

  const send = async (event?: SubmitEvent) => {
    event?.preventDefault();
    const note = draft.trim();
    if (!identity || !note || sending) return;
    setSending(true);
    try {
      setState(await addQuickNote(campaignId, note, identity, titles));
      setDraft('');
      setFailed(false);
    } catch (err) {
      console.error('[cockpit-notes] Saving the note failed:', err);
      showToast(err instanceof JournalError && err.status === 413 ? labels.full : labels.failed, 'danger');
    } finally {
      setSending(false);
    }
  };

  if (!identity) return <p className="text-2xs text-fg-muted">{labels.locked}</p>;
  if (!state) return <p className={failed ? 'text-2xs text-danger' : 'text-2xs text-fg-muted'}>{failed ? labels.failed : labels.loading}</p>;

  const target = state.entry?.payload.title || (state.sessionId ? labels.sessionTarget : labels.dayTarget);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <p className="text-2xs text-fg-muted">
        {formatMessage(labels.target, { title: target })}
        {journalHref && (
          <>
            {' '}
            <a href={journalHref} className="text-accent hover:underline">
              {labels.openJournal}
            </a>
          </>
        )}
      </p>
      {bullets.length > 0 ? (
        <ul ref={list} className="max-h-48 max-sm:max-h-none max-sm:min-h-0 max-sm:flex-1 space-y-1 overflow-y-auto rounded-lg border border-line-subtle bg-surface-sunken p-2.5 text-xs leading-relaxed text-fg-secondary">
          <NoteBullets bullets={bullets} campaignId={campaignId} identity={identity} lang={lang} />
        </ul>
      ) : (
        <p className="text-2xs text-fg-faint">{labels.empty}</p>
      )}
      <form className="mt-auto flex items-end gap-2" onSubmit={(event) => void send(event)}>
        <textarea
          rows={2}
          value={draft}
          maxLength={QUICK_NOTE_MAX}
          placeholder={labels.placeholder}
          aria-label={labels.placeholder}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
          className="realm-input realm-input--compact min-w-0 flex-1 resize-none leading-relaxed"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          title={labels.send}
          aria-label={labels.send}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg disabled:opacity-50"
        >
          <Icon name="send" />
        </button>
      </form>
    </div>
  );
}
