/**
 * A release note as the large view shows it (plan 04, section 11: FB-2, FB-3
 * and FB-14): the whole picture, its points and how it works. The dialog around
 * it carries title and area. Shared by the versions page (NoteViewer), the
 * "What's new" dialog and the preview in the admin console. Styles:
 * releases.css, brought by what shows it.
 */
import FullPicture from './FullPicture';
import type { TranslationDictionary } from '../../i18n/en';
import type { DialogSlide } from '../../lib/releases/notes';

interface Props {
  slide: DialogSlide;
  labels: TranslationDictionary['versions']['view'];
}

/** The short points: rows with a thin line between them */
export function NotePoints({ points }: { points: readonly string[] }) {
  if (points.length === 0) return null;
  return (
    <ul className="realm-list-rule pl-3 text-sm text-fg">
      {points.map((point, index) => (
        <li key={index} className="py-3">
          {point}
        </li>
      ))}
    </ul>
  );
}

export default function NoteView({ slide, labels }: Props) {
  const paragraphs = slide.details?.split(/\n\s*\n/).map((text) => text.trim()).filter(Boolean) ?? [];
  return (
    <div className="realm-note-view">
      <FullPicture slide={slide} labels={labels} />
      <div className="space-y-6">
        {slide.body && <p className="whitespace-pre-line text-sm text-fg">{slide.body}</p>}
        <NotePoints points={slide.points} />
        {paragraphs.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-serif text-xl font-medium text-heading">{labels.details}</h3>
            {paragraphs.map((text, index) => (
              <p key={index} className="whitespace-pre-line text-sm text-fg">
                {text}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
