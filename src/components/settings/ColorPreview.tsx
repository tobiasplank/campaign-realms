/**
 * How a page looks in the mixed colors, by night or by day whatever mode the
 * page itself has: the real parts of the app, none of them to be used. The
 * numbers say which of the three colors each part takes.
 */
import type { CSSProperties } from 'react';
import '../../styles/settings-look.css';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/settings';
import { artSrcSet, artUrl } from '../../lib/art';
import { SEAL, SEAL_VIEW_BOX } from '../../lib/brand/seal';
import { themeColors, THEME_COLOR_NAMES, type OwnColors, type ThemeMode } from '../../lib/themeColors';
import { formatMessage } from '../../lib/ui/format';

const PICTURES = { dark: 'auth-camp', light: 'banner-road' } as const;
const XP = { value: 6900, all: 14000 };

const Mark = ({ children }: { children: number }) => <span className="realm-mixer__number">{children}</span>;

interface ColorPreviewProps {
  lang: Locale;
  own: OwnColors;
  mode: ThemeMode;
  /** On phones only one of the two previews shows */
  shownNarrow: boolean;
}

export default function ColorPreview({ lang, own, mode, shownNarrow }: ColorPreviewProps) {
  const t = getTranslations(lang).settings.colors;
  const colors = themeColors(own, mode);
  const number = new Intl.NumberFormat(lang);
  const picture = PICTURES[mode];
  const style = Object.fromEntries(THEME_COLOR_NAMES.map((name) => [`--realm-${name}`, colors[name]])) as CSSProperties;
  return (
    <div role="img" aria-label={`${t.preview}: ${mode === 'dark' ? t.night : t.day}`} className="realm-mixer__preview" data-theme-preview="own" data-mixer-mode={mode} data-hidden-narrow={shownNarrow ? undefined : ''} style={style}>
      <img src={artUrl(picture)} srcSet={artSrcSet(picture, 'webp')} sizes="(min-width: 75rem) 24rem, 80vw" alt="" loading="lazy" decoding="async" />
      <div className="realm-mixer__row">
        <svg viewBox={SEAL_VIEW_BOX} width={34} height={34} className="realm-brand-seal shrink-0" aria-hidden="true">
          {SEAL.map(({ d, tone, transform }) => (
            <path key={`${tone}${d}`} data-tone={tone} fillRule="evenodd" transform={transform} d={d} />
          ))}
        </svg>
        <Mark>{2}</Mark>
        <span className="realm-chosen ml-1 py-2 font-bold">{t.sampleOverview}</span>
        <Mark>{3}</Mark>
        <span className="ml-1">{t.sampleQuests}</span>
      </div>
      <p className="realm-mixer__row mt-2 font-serif text-2xl font-semibold leading-tight">
        {mode === 'dark' ? t.night : t.day}
        <Mark>{1}</Mark>
      </p>
      <p className="mt-1 text-sm">
        {t.sampleRoll} <b className="realm-mixer__value">17</b>
      </p>
      <div className="realm-mixer__row mt-3">
        <span className="realm-btn realm-btn--primary">{t.sampleButton}</span>
        <Mark>{2}</Mark>
        <span className="realm-btn realm-btn--ghost">{t.sampleEdit}</span>
      </div>
      <div className="realm-mixer__well text-sm">
        <div className="realm-mixer__row">
          {t.sampleXp}
          <Mark>{3}</Mark>
          <b className="ml-auto">{formatMessage(t.sampleXpValue, { value: number.format(XP.value), all: number.format(XP.all) })}</b>
        </div>
        <span className="realm-mixer__bar" />
        <div className="realm-mixer__row mt-2" data-line="">
          {t.sampleSwitch}
          <Mark>{1}</Mark>
          <span className="ml-auto" />
          <Mark>{2}</Mark>
          <span className="toggle-control toggle--md toggle--default toggle--shape-rounded relative inline-flex shrink-0 items-center" inert>
            <input type="checkbox" checked readOnly tabIndex={-1} aria-hidden="true" className="toggle-input sr-only" />
            <span className="toggle-track" />
            <span className="toggle-thumb">
              <span className="toggle-thumb-inner" />
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
