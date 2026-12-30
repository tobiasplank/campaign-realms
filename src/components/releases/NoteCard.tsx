/**
 * The large card of a highlight on the versions page (plan
 * 20261221_plan_next_stage/01_versioning.md, phase 3), also the preview in the
 * admin console. A click anywhere opens the large view (NoteViewer listens for
 * its button). Rendered on the server except in the console.
 */
import NotePicture from './NotePicture';
import type { DialogSlide } from '../../lib/releases/notes';
import { NOTE_OPEN_ATTRIBUTE } from '../../lib/releases/wire';
import '../../styles/releases.css';

interface Props {
  slides: readonly DialogSlide[];
  /** Name of the area */
  area: string;
  /** Without it the card is a mere preview */
  opens?: boolean;
}

export default function NoteCard({ slides: [first, ...rest], area, opens = false }: Props) {
  if (!first) return null;
  // Texts from before the console are long: only their titles show
  const lines = [...(first.body ? [] : first.points), ...rest.map((slide) => slide.title)];
  return (
    <article className="realm-note-card">
      <NotePicture slide={first} sizes="(min-width: 64rem) 30rem, 100vw" />
      <p className="mt-2 text-2xs text-fg-secondary">{area}</p>
      <h3 className="font-serif text-xl font-medium leading-snug text-heading">
        {opens ? (
          <button type="button" className="realm-note-open" aria-haspopup="dialog" {...{ [NOTE_OPEN_ATTRIBUTE]: first.noteId }}>
            {first.title}
          </button>
        ) : (
          first.title
        )}
      </h3>
      {lines.length > 0 && (
        <ul className="mt-1 space-y-1 text-sm text-fg">
          {lines.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}
    </article>
  );
}
