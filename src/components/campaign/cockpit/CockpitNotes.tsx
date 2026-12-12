/**
 * The member's notes in the cockpit (alpha A4, journal module): one private
 * row per campaign, end-to-end encrypted for the member only (see
 * src/lib/journal/privateCrypto.ts). Notes kept in this browser before
 * (localStorage `realm_dm_quick_notes`) move into the first campaign that
 * has none yet.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { onIdentityUnlocked } from '../../../lib/realtime/events';
import { JOURNAL_LIMITS } from '../../../lib/journal/entry';
import { loadCockpitNotes, saveCockpitNotes, type OpenCockpitNotes } from '../../../lib/journal/store';

const LEGACY_KEY = 'realm_dm_quick_notes';
const SAVE_DELAY_MS = 1000;
/** "Saving..." only shows when a request takes longer than this */
const SHOW_SAVING_AFTER_MS = 300;

interface CockpitNotesProps {
  userId: string;
  campaignId: string;
  labels: { placeholder: string; saving: string; failed: string; locked: string };
}

export default function CockpitNotes({ userId, campaignId, labels }: CockpitNotesProps) {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle');
  const stored = useRef<OpenCockpitNotes | null>(null);
  const pending = useRef<string | null>(null);
  const saving = useRef<Promise<void> | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const checkIdentity = useCallback(() => {
    void loadIdentityState(userId).then((state) => {
      if (state.state === 'unlocked') setIdentity(state.identity);
    });
  }, [userId]);
  useEffect(() => {
    checkIdentity();
    return onIdentityUnlocked(checkIdentity);
  }, [checkIdentity]);

  const flush = useCallback(async () => {
    if (!identity || saving.current) return;
    const next = pending.current;
    if (next === null || next === (stored.current?.text ?? '')) return;
    pending.current = null;
    const slow = window.setTimeout(() => setStatus('saving'), SHOW_SAVING_AFTER_MS);
    saving.current = saveCockpitNotes(campaignId, next, stored.current, identity)
      .then((saved) => {
        stored.current = saved;
        setStatus('idle');
      })
      .catch((err: unknown) => {
        console.error('[cockpit-notes] Saving the notes failed:', err);
        if (pending.current === null) pending.current = next;
        setStatus('failed');
      })
      .finally(() => {
        window.clearTimeout(slow);
        saving.current = null;
        // Typing went on while the request ran
        if (pending.current !== null && pending.current !== next) void flush();
      });
    await saving.current;
  }, [campaignId, identity]);

  useEffect(() => {
    if (!identity) return;
    let active = true;
    void loadCockpitNotes(campaignId, identity)
      .then((notes) => {
        if (!active) return;
        stored.current = notes;
        let legacy = '';
        try {
          legacy = window.localStorage.getItem(LEGACY_KEY) ?? '';
        } catch {}
        if (!notes && legacy.trim()) {
          setText(legacy);
          pending.current = legacy;
          void flush().then(() => {
            try {
              if (stored.current) window.localStorage.removeItem(LEGACY_KEY);
            } catch {}
          });
          return;
        }
        setText(notes?.text ?? '');
      })
      .catch((err: unknown) => {
        console.error('[cockpit-notes] Loading the notes failed:', err);
        if (active) setStatus('failed');
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, flush]);

  // Save what is still waiting when the page goes away
  useEffect(() => {
    const leave = () => {
      window.clearTimeout(timer.current);
      void flush();
    };
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [flush]);

  if (!identity) return <p className="text-2xs text-fg-muted">{labels.locked}</p>;

  return (
    <div className="flex flex-1 flex-col gap-1">
      <textarea
        rows={4}
        value={text ?? ''}
        disabled={text === null}
        maxLength={JOURNAL_LIMITS.text}
        placeholder={labels.placeholder}
        aria-label={labels.placeholder}
        onChange={(event) => {
          const value = event.target.value;
          setText(value);
          pending.current = value;
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
        }}
        onBlur={() => {
          window.clearTimeout(timer.current);
          void flush();
        }}
        className="w-full flex-1 resize-none rounded-lg border border-line bg-surface-sunken p-2.5 text-xs leading-relaxed text-fg-secondary outline-none transition-colors focus:border-line-gold"
      />
      {status !== 'idle' && (
        <p className={status === 'failed' ? 'text-2xs text-danger' : 'text-2xs text-fg-faint'} role="status">
          {status === 'failed' ? labels.failed : labels.saving}
        </p>
      )}
    </div>
  );
}
