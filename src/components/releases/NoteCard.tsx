/**
 * Release notes on the versions page (plan
 * 20261221_plan_next_stage/01_versioning.md, phase 3): the large card of a
 * highlight, also the preview in the admin console, and the row of any other
 * note. Both open the large view with a click anywhere (NoteViewer listens for
 * their buttons). Rendered on the server except in the console.
 */
import Artwork from '../base/Artwork';
import { artFor } from '../../lib/art';
import { NOTE_OPEN_ATTRIBUTE } from '../../lib/releases/wire';
import { imageFor, type ReleaseSlide } from '../../lib/releases/notes';
import type { Locale } from '../../i18n';
import '../../styles/releases.css';

interface Props {
  /** Opens the large view; without it the card is a mere preview */
  id?: string;
  slides: readonly ReleaseSlide[];
  /** Name of the area */
  area: string;
  locale: Locale;
}

function Picture({ slide, locale, sizes }: { slide: ReleaseSlide; locale: Locale; sizes: string }) {
  const image = imageFor(slide.image, locale);
  if (image) return <img src={image} alt={slide.alt?.[locale] ?? ''} loading="lazy" decoding="async" />;
  return slide.art && artFor(slide.art) ? <Artwork id={slide.art} sizes={sizes} /> : null;
}

const hasPicture = (slide: ReleaseSlide) => Boolean(slide.image || (slide.art && artFor(slide.art)));

/** The title; its button covers the whole card */
function Title({ id, children }: { id?: string; children: string }) {
  if (!id) return children;
  return (
    <button type="button" className="realm-note-open" aria-haspopup="dialog" {...{ [NOTE_OPEN_ATTRIBUTE]: id }}>
      {children}
    </button>
  );
}

function Texts({ slide, locale }: { slide: ReleaseSlide; locale: Locale }) {
  // Drafts in the preview may have empty points
  const points = slide.points.map((point) => point[locale]).filter(Boolean);
  return (
    <>
      {points.length > 0 && (
        <ul className="list-disc space-y-1 pl-4 text-xs text-fg-secondary">
          {points.map((point, index) => (
            <li key={index}>{point}</li>
          ))}
        </ul>
      )}
      {slide.body && <p className="text-xs text-fg-secondary">{slide.body[locale]}</p>}
    </>
  );
}

export function NoteCard({ id, slides, area, locale }: Props) {
  const [first, ...rest] = slides;
  if (!first) return null;
  return (
    <article className={`${id ? 'realm-note-card ' : ''}flex h-full flex-col overflow-hidden rounded-lg border border-line-subtle bg-surface-sunken`}>
      {hasPicture(first) && (
        <div className="realm-note-media">
          <Picture slide={first} locale={locale} sizes="(min-width: 64rem) 20rem, 100vw" />
        </div>
      )}
      <div className="space-y-1.5 p-3">
        <p className="text-2xs font-semibold text-accent">{area}</p>
        <h3 className="text-sm font-semibold text-fg">
          <Title id={id}>{first.title[locale]}</Title>
        </h3>
        {/* Texts from before the console are long: only their titles show */}
        {!first.body && <Texts slide={first} locale={locale} />}
        {rest.length > 0 && (
          <ul className="list-disc space-y-1 pl-4 text-xs text-fg-secondary">
            {rest.map((slide, index) => (
              <li key={index}>{slide.title[locale]}</li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

export function NoteRow({ id, slides, area, locale }: Props) {
  const [first] = slides;
  if (!first) return null;
  return (
    <div className="realm-note-row realm-note-card">
      {hasPicture(first) && (
        <span className="realm-note-media">
          <Picture slide={first} locale={locale} sizes="9rem" />
        </span>
      )}
      <div className="min-w-0">
        <p className="text-2xs font-semibold text-accent">{area}</p>
        <p className="text-sm text-fg">
          <Title id={id}>{first.title[locale]}</Title>
        </p>
      </div>
    </div>
  );
}
