/**
 * The opened quest as a scroll (plan 20261219_plan_ui_feedback_round, F3.3):
 * the page dims, a closed scroll with a wax seal appears in the middle, the
 * seal pops off and the scroll unrolls. The picture sits large above the
 * text. A native <dialog>, so focus stays inside and Escape closes it.
 * Keyframes and the parchment palette live in `src/styles/quests.css`; with
 * reduced motion the scroll is simply open.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import Icon from '../base/Icon';
import type { QuestImage, QuestPaper as PaperKind } from '../../lib/quests/quest';
import { Seal, useQuestImage } from './QuestPaper';

interface QuestScrollProps {
  open: boolean;
  /** Changes re-run the animation (another quest opened) */
  id: string | null;
  title: string;
  paper: PaperKind | 'sealed';
  image?: QuestImage | null;
  onClose: () => void;
  closeLabel: string;
  children: ReactNode;
}

function ScrollPicture({ image }: { image: QuestImage }) {
  const url = useQuestImage(image);
  if (!url) return null;
  return (
    <figure className={`realm-scroll__img ${image.ink ? 'realm-scroll__img--ink' : ''}`}>
      <img src={url} alt="" />
    </figure>
  );
}

export default function QuestScroll({ open, id, title, paper, image, onClose, closeLabel, children }: QuestScrollProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-noninteractive-element-interactions -- a click beside the scroll closes; the native dialog closes with Escape
    <dialog
      ref={ref}
      className="realm-scroll-dialog"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      {open && (
        <div key={id ?? 'none'} className="realm-scroll" data-paper={paper}>
          <div className="realm-scroll__rod" aria-hidden="true" />
          <div className="realm-scroll__roll">
            <div className="realm-scroll__sheet">
              <button type="button" className="realm-scroll__close" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
                <Icon name="close" />
              </button>
              {image && <ScrollPicture image={image} />}
              {children}
            </div>
          </div>
          <div className="realm-scroll__rod" aria-hidden="true" />
          <div className="realm-scroll__seal" aria-hidden="true">
            <Seal fill="#8f1c24" mark="#c84049" />
          </div>
        </div>
      )}
    </dialog>
  );
}
