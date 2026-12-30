/**
 * A release note as a row that opens it: small picture, area, title. In the
 * list "Also new" of the versions page (rendered on the server, NoteViewer
 * listens for its button) and in the "What's new" dialog (`onOpen`).
 */
import Icon from '../base/Icon';
import NotePicture from './NotePicture';
import type { DialogSlide } from '../../lib/releases/notes';
import { NOTE_OPEN_ATTRIBUTE } from '../../lib/releases/wire';

interface Props {
  slide: DialogSlide;
  /** Name of the area */
  area: string;
  onOpen?: () => void;
}

export default function NoteRow({ slide, area, onOpen }: Props) {
  return (
    <button type="button" className="realm-note-row" aria-haspopup={onOpen ? undefined : 'dialog'} onClick={onOpen} {...(!onOpen && { [NOTE_OPEN_ATTRIBUTE]: slide.noteId })}>
      <NotePicture slide={slide} sizes="6rem" />
      <span className="min-w-0 flex-1">
        <span className="block text-2xs text-fg-secondary">{area}</span>
        <span className="block font-serif text-lg font-semibold leading-snug text-heading">{slide.title}</span>
      </span>
      <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
    </button>
  );
}
