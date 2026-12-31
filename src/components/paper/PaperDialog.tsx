/**
 * PaperDialog: something written on paper, opened in front of the page (plan
 * 20261221_plan_next_stage/02, 6.1). A native <dialog>, so focus stays
 * inside and Escape closes it. Every paper opens in its own way
 * (`papers.tsx`): in full the first time on a device, then short; a click or
 * key skips it, the text is there for screen readers from the start.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import Icon from '../base/Icon';
import { PaperContext } from './context';
import { PaperTear } from './PaperMark';
import type { WaxColor } from '../base/WaxSeal';
import { PAPERS, type PaperWear } from './papers';
import { OPENED_KEY, PAPER_CLOSE_MS, PAPER_MARK_MS, choosePlay, openingMs, parseOpened, type PaperLook } from '../../lib/paper/play';
import type { QuestEnding } from '../../lib/quests/quest';
import { reducedMotion, scrollBehavior } from '../../lib/ui/motion';
import styles from '../../styles/paper.late.css?url';
import { openModal, ownCancel } from '../../lib/ui/modal';

/** By address, so that pages start without them; `later` loads them before the dialog shows */
export { styles };

export interface PaperDialogProps {
  open: boolean;
  /** Changes re-run the opening (another paper) */
  id: string | null;
  title: string;
  look: PaperLook;
  /** How it ended; its mark comes down once while `markFresh`, then `onMarked` is called */
  ending?: QuestEnding | null;
  markFresh?: boolean;
  /** Documents: condition of the paper and color of its seal */
  wear?: PaperWear | null;
  wax?: WaxColor;
  onMarked?: () => void;
  onClose: () => void;
  closeLabel: string;
  children: ReactNode;
  /** Said by the app and not written on the paper: stands below it, and both scroll together */
  below?: ReactNode;
}

export default function PaperDialog({ open, id, below, ...props }: PaperDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState(false);
  const { onClose } = props;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) openModal(dialog);
    if (!open && dialog.open) dialog.close();
    if (!open) setClosing(false);
  }, [open]);

  // Taken out of the page while open, it gives the focus back only when it closes before that
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => dialog?.close();
  }, []);

  // Another paper in the open dialog (a broken seal) takes the focused button away
  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.contains(document.activeElement)) dialog.querySelector('button')?.focus();
  }, [open, id]);

  const latestClose = useRef(onClose);
  useEffect(() => {
    latestClose.current = onClose;
  });
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => latestClose.current(), PAPER_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [closing]);

  const close = useCallback(() => {
    if (reducedMotion()) latestClose.current();
    else setClosing(true);
  }, []);

  return (
    // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-noninteractive-element-interactions -- a click beside the paper closes; the native dialog closes with Escape
    <dialog
      ref={ref}
      className={below ? 'realm-paper-dialog realm-paper-dialog--below' : 'realm-paper-dialog'}
      data-closing={closing || undefined}
      aria-label={props.title}
      onCancel={ownCancel(close)}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
    >
      {open && <OpenPaper key={id ?? 'none'} {...props} closing={closing} onClose={close} />}
      {open && below && <div className="realm-paper-below">{below}</div>}
    </dialog>
  );
}

function OpenPaper({ look, ending = null, markFresh = false, onMarked, wear, wax, closing, onClose, closeLabel, children }: Omit<PaperDialogProps, 'open' | 'id' | 'below'> & { closing: boolean }) {
  const paper = useRef<HTMLDivElement>(null);
  const [play, setPlay] = useState(() => choosePlay(look, parseOpened(window.localStorage.getItem(OPENED_KEY)), reducedMotion()));
  const [marking, setMarking] = useState<'play' | null>(null);
  const waits = ending !== null && markFresh && !reducedMotion();

  useEffect(() => {
    if (!play) return;
    const opened = parseOpened(window.localStorage.getItem(OPENED_KEY));
    if (!opened.includes(look)) window.localStorage.setItem(OPENED_KEY, JSON.stringify([...opened, look]));
    const timer = window.setTimeout(() => setPlay(null), openingMs(look, play) + 60);
    const skip = () => setPlay(null);
    window.addEventListener('keydown', skip);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', skip);
    };
  }, [play, look]);

  // The mark comes down once the paper lies open, also when the quest ends while it is read
  const marked = useRef(onMarked);
  useEffect(() => {
    marked.current = onMarked;
  });
  useEffect(() => {
    if (play || ending === null || !markFresh) return;
    if (reducedMotion()) {
      marked.current?.();
      return;
    }
    paper.current?.querySelector('.realm-mark')?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
    setMarking('play');
    const timer = window.setTimeout(() => {
      setMarking(null);
      marked.current?.();
    }, PAPER_MARK_MS + 60);
    return () => window.clearTimeout(timer);
  }, [play, ending, markFresh]);

  const Paper = PAPERS[look];
  return (
    <PaperContext.Provider value={look === 'sealed' || look === 'sealed-charter' ? null : look}>
      {/* A click skips the opening; any key does the same (window listener) */}
      <div
        ref={paper}
        className={`realm-paper realm-paper--${look}`}
        data-play={closing ? 'close' : (play ?? undefined)}
        data-end={ending ?? undefined}
        data-mark={waits ? (marking ?? 'wait') : undefined}
        onClickCapture={() => setPlay(null)}
      >
        <Paper
          edge={ending === 'failed' && <PaperTear />}
          wear={wear}
          wax={wax}
          close={
            <button type="button" className="realm-paper__round realm-paper__close" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
              <Icon name="close" />
            </button>
          }
        >
          {children}
        </Paper>
      </div>
    </PaperContext.Provider>
  );
}
