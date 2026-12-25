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
import { latePart } from '../../lib/ui/latePart';
import { showLastingToast } from '../../lib/ui/toast';
import { reloadPage } from '../../lib/ui/unsavedText';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { whenIdle } from '../../lib/ui/whenIdle';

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
  /**
   * The part could not be loaded: lets its owner take back what asked for it, so asking again tries again.
   * A dialog (nothing stands in its place) is closed through its `onClose` without this
   */
  failed?: (props: P) => void;
}

/** A part with a way to fetch its file before it is rendered, for pages that surely need it, and to ask whether it is there */
export type LaterPart<P> = ComponentType<P> & { preload: () => void; ready: () => boolean };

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
  showLastingToast(t.partFailed, { label: t.reload, run: reloadPage }, 'danger');
}

/** The button that opened a dialog works again once the dialog counts as closed */
function closeAgain(props: object): void {
  if ('onClose' in props && typeof props.onClose === 'function') props.onClose();
}

export function later<P extends object>(load: () => Promise<{ default: ComponentType<P>; styles?: string }>, { start = 'now', event, ahead = false, spinner = false, placeholder: Placeholder, className = '', failed }: Options<P> = {}): LaterPart<P> {
  const part = latePart(load);

  function Later(props: P) {
    const [View, setView] = useState<ComponentType<P> | null>(() => part.ready());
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
        void part.fetch().then(
          (view) => active && setView(() => view),
          (err: unknown) => {
            if (!active) return;
            // Nothing is on its way any more, so nothing spins behind the message
            setAsked(false);
            reportFailure(err, start === 'idle' && heard.current === null);
            if (failed) failed(current.current);
            else if (start === 'now' && !spinner && !Placeholder) closeAgain(current.current);
          },
        );
      };
      const listener = (incoming: Event) => {
        heard.current = incoming;
        run();
      };
      if (event) window.addEventListener(event, listener);
      const cancel = start === 'idle' ? whenIdle(run) : start === 'seen' && place.current ? whenSeen(place.current, run) : undefined;
      const cancelAhead = ahead && start !== 'now' ? whenIdle(() => void part.fetch().catch(() => undefined)) : undefined;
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
  return Object.assign(Later, { preload: () => void part.fetch().catch(() => undefined), ready: () => part.ready() !== null });
}
