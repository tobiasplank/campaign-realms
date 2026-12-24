/**
 * Parts of an island that load on their own when they are needed (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S8): dialogs, drawers,
 * editors, other tabs, the cockpit and work in the background, so a page
 * starts without them.
 *
 * `later(() => import('./QuestEditor'))` returns a component with the same
 * props. Parts that fill a place of the page show a spinner after 300 ms.
 * A part that exports `styles`, the address of a style file, is shown once
 * they are there (`src/lib/ui/lateStyles.ts`).
 * When the file is gone (a release since the page opened) a toast offers to
 * load the page again.
 */
import { useEffect, useRef, useState, type ComponentType } from 'react';
import Icon from './Icon';
import { getTranslations } from '../../i18n';
import '../../i18n/parts/base';
import { pageLocale } from '../../i18n/load';
import { loadStyles } from '../../lib/ui/lateStyles';
import { showLastingToast } from '../../lib/ui/toast';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';

interface Options<P> {
  /**
   * When the part loads: as soon as it is rendered (default), once the page
   * has nothing else to do, once its place is seen, or only on `event`
   */
  start?: 'now' | 'idle' | 'seen' | 'event';
  /** Window event the part listens to: it loads the part, which then hears it again */
  event?: string;
  /** Fetch the file once the page has nothing else to do, so opening the part never waits */
  ahead?: boolean;
  /** The part stands in the page, so waiting for it is shown */
  spinner?: boolean;
  /** What stands in its place while it loads, instead of the spinner */
  placeholder?: ComponentType<P>;
  /** Classes of its place while it loads */
  className?: string;
  /** The part could not be loaded: lets its owner take back what asked for it, so asking again tries again */
  failed?: (props: P) => void;
}

/** A part with a way to fetch its file before it is rendered, for pages that surely need it */
export type LaterPart<P> = ComponentType<P> & { preload: () => void };

/** Longest wait for a quiet moment */
const IDLE_MS = 4000;

/** Runs once the page has nothing else to do; returns how to cancel it */
export function whenIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback !== 'function') {
    const timer = window.setTimeout(run, IDLE_MS / 2);
    return () => window.clearTimeout(timer);
  }
  const handle = window.requestIdleCallback(run, { timeout: IDLE_MS });
  return () => window.cancelIdleCallback(handle);
}

function whenSeen(place: Element, run: () => void): () => void {
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    run();
  });
  observer.observe(place);
  return () => observer.disconnect();
}

/** Tells the member that a part of the page did not load and offers to load the page again */
export function reportFailure(err: unknown, silent: boolean): void {
  console.error('[later] Loading a part of the page failed:', err instanceof Error ? err.name : 'unknown');
  if (silent) return;
  const t = getTranslations(pageLocale()).ui;
  showLastingToast(t.partFailed, { label: t.reload, run: () => window.location.reload() }, 'danger');
}

export function later<P extends object>(load: () => Promise<{ default: ComponentType<P>; styles?: string }>, { start = 'now', event, ahead = false, spinner = false, placeholder: Placeholder, className = '', failed }: Options<P> = {}): LaterPart<P> {
  let loaded: ComponentType<P> | null = null;
  let request: Promise<ComponentType<P>> | null = null;
  const fetchPart = () =>
    (request ??= load()
      .then(async (module) => {
        if (module.styles) await loadStyles(module.styles);
        return (loaded = module.default);
      })
      .catch((err: unknown) => {
        // Asked again, it is fetched again
        request = null;
        throw err;
      }));

  function Later(props: P) {
    const [View, setView] = useState<ComponentType<P> | null>(() => loaded);
    const [asked, setAsked] = useState(false);
    const place = useRef<HTMLSpanElement>(null);
    /** The event that asked for the part, for the part itself once it listens */
    const heard = useRef<Event | null>(null);
    const current = useRef(props);
    useEffect(() => {
      current.current = props;
    });
    const waiting = useDelayedFlag(spinner && asked && View === null);

    useEffect(() => {
      if (View) return;
      let active = true;
      const run = () => {
        setAsked(true);
        void fetchPart().then(
          (part) => active && setView(() => part),
          (err: unknown) => {
            if (!active) return;
            // Nothing is on its way any more, so nothing spins behind the message
            setAsked(false);
            reportFailure(err, start === 'idle' && heard.current === null);
            failed?.(current.current);
          },
        );
      };
      const listener = (incoming: Event) => {
        heard.current = incoming;
        run();
      };
      if (event) window.addEventListener(event, listener);
      const cancel = start === 'idle' ? whenIdle(run) : start === 'seen' && place.current ? whenSeen(place.current, run) : undefined;
      const cancelAhead = ahead && start !== 'now' ? whenIdle(() => void fetchPart().catch(() => undefined)) : undefined;
      if (start === 'now') run();
      return () => {
        active = false;
        cancel?.();
        cancelAhead?.();
        if (event) window.removeEventListener(event, listener);
      };
    }, [View]);

    // The part's own effects ran before this one, so it listens by now
    useEffect(() => {
      const incoming = heard.current;
      if (!View || !incoming) return;
      heard.current = null;
      window.dispatchEvent(incoming instanceof CustomEvent ? new CustomEvent(incoming.type, { detail: incoming.detail as unknown }) : new Event(incoming.type));
    }, [View]);

    if (View) return <View {...props} />;
    if (Placeholder) return <Placeholder {...props} />;
    if (!spinner && start !== 'seen') return null;
    return (
      <span ref={place} className={`block min-h-6 text-accent ${className}`}>
        {waiting && <Icon name="loader" className="animate-spin" />}
      </span>
    );
  }

  // A failure is told once the part is rendered
  return Object.assign(Later, { preload: () => void fetchPart().catch(() => undefined) });
}
