/**
 * Heroic Inspiration as a frame around the character portrait, with an icon
 * at the bottom center and a small caption below. Grey without inspiration;
 * clicking the portrait gains it and the frame lights up, clicking again
 * uses it.
 */
import type { ReactNode } from 'react';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../styles/play.css';

interface InspirationPortraitProps {
  active: boolean;
  onChange: (active: boolean) => void;
  disabled?: boolean;
  labels: TranslationDictionary['characters']['play'];
  children: ReactNode;
}

export default function InspirationPortrait({ active, onChange, disabled = false, labels, children }: InspirationPortraitProps) {
  return (
    <button
      type="button"
      className={active ? 'realm-inspiration-toggle realm-inspiration-toggle--active' : 'realm-inspiration-toggle'}
      aria-pressed={active}
      aria-label={labels.inspiration}
      title={active ? labels.inspirationOn : labels.inspirationOff}
      disabled={disabled}
      onClick={() => onChange(!active)}
    >
      <span className="realm-inspiration">
        {children}
        <span className="realm-inspiration__badge" aria-hidden="true">
          <Icon name="sparkles" />
        </span>
      </span>
      {/* Explains what the frame means */}
      <span className="realm-inspiration__caption">{labels.inspiration}</span>
    </button>
  );
}
