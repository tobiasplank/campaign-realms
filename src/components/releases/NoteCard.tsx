/**
 * Release notes on the versions page (plan
 * 20261221_plan_next_stage/01_versioning.md, phase 3): the large card of a
 * highlight, also the preview in the admin console, and the row of any other
 * note, which opens its points. Rendered on the server except in the console.
 */
import Artwork from '../base/Artwork';
import { artFor } from '../../lib/art';
import { imageFor, type ReleaseSlide } from '../../lib/releases/notes';
import type { Locale } from '../../i18n';

interface Props {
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

export function NoteCard({ slides, area, locale }: Props) {
  const [first, ...rest] = slides;
  if (!first) return null;
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-lg border border-line-subtle bg-surface-sunken">
      {hasPicture(first) && (
        <div className="realm-note-media">
          <Picture slide={first} locale={locale} sizes="(min-width: 64rem) 20rem, 100vw" />
        </div>
      )}
      <div className="space-y-1.5 p-3">
        <p className="text-2xs font-semibold text-accent">{area}</p>
        <h3 className="text-sm font-semibold text-fg">{first.title[locale]}</h3>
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

export function NoteRow({ slides, area, locale }: Props) {
  const [first] = slides;
  if (!first) return null;
  return (
    <details className="realm-note-row">
      <summary>
        {hasPicture(first) && (
          <span className="realm-note-media">
            <Picture slide={first} locale={locale} sizes="9rem" />
          </span>
        )}
        <span className="min-w-0">
          <span className="block text-2xs font-semibold text-accent">{area}</span>
          <span className="block text-sm text-fg">{first.title[locale]}</span>
        </span>
      </summary>
      <div className="space-y-2 pt-3">
        {hasPicture(first) && (
          <div className="realm-note-media">
            <Picture slide={first} locale={locale} sizes="(min-width: 64rem) 30rem, 100vw" />
          </div>
        )}
        {slides.map((slide, index) => (
          <div key={index} className="space-y-1">
            {index > 0 && <p className="text-xs font-semibold text-fg">{slide.title[locale]}</p>}
            <Texts slide={slide} locale={locale} />
          </div>
        ))}
      </div>
    </details>
  );
}
