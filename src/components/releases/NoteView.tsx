/**
 * A release note as the large view shows it (plan 04, section 11: FB-2, FB-3
 * and FB-14): the whole picture, its points and how it works. Shared by the
 * versions page (NoteViewer) and the preview in the admin console.
 */
import FullPicture from './FullPicture';
import type { TranslationDictionary } from '../../i18n/en';
import type { DialogSlide } from '../../lib/releases/notes';
import '../../styles/releases.css';

interface Props {
  slide: DialogSlide & { details?: string };
  /** Name of the area */
  area: string;
  labels: TranslationDictionary['versions']['view'];
}

export default function NoteView({ slide, area, labels }: Props) {
  const paragraphs = slide.details?.split(/\n\s*\n/).map((text) => text.trim()).filter(Boolean) ?? [];
  return (
    <div className="realm-note-view">
      <FullPicture slide={slide} labels={labels} />
      <div className="space-y-4">
        <div>
          <p className="text-2xs font-semibold text-accent">{area}</p>
          <h3 className="font-serif text-xl font-bold text-heading">{slide.title}</h3>
        </div>
        {slide.body && <p className="text-sm text-fg-secondary whitespace-pre-line">{slide.body}</p>}
        {slide.points.length > 0 && (
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-fg-secondary">
            {slide.points.map((point, index) => (
              <li key={index}>{point}</li>
            ))}
          </ul>
        )}
        {paragraphs.length > 0 && (
          <div className="space-y-2 border-t border-line-subtle pt-4">
            <h4 className="text-sm font-semibold text-fg">{labels.details}</h4>
            {paragraphs.map((text, index) => (
              <p key={index} className="text-sm text-fg-secondary whitespace-pre-line">
                {text}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
