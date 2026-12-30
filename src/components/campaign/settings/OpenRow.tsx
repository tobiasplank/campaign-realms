/** A row on a surface that leads on: a part of the settings, a coin, a stage of wear */
import type { MouseEvent, ReactNode } from 'react';
import Icon from '../../base/Icon';
import '../../../styles/campaign-setup.css';

interface OpenRowProps {
  label: ReactNode;
  hint?: string;
  picture?: ReactNode;
  /** An address, or only something that opens */
  href?: string;
  onClick: (event: MouseEvent) => void;
}

export default function OpenRow({ label, hint, picture, href, onClick }: OpenRowProps) {
  const content = (
    <>
      {picture}
      <span className="realm-setup-row__words">
        <span className="realm-setup-label">{label}</span>
        {hint && <span className="realm-setup-hint">{hint}</span>}
      </span>
      <Icon name="chevron-right" className="shrink-0" />
    </>
  );
  return href === undefined ? (
    <button type="button" className="realm-setup-row realm-setup-open" onClick={onClick}>
      {content}
    </button>
  ) : (
    <a href={href} className="realm-setup-row realm-setup-open" onClick={onClick}>
      {content}
    </a>
  );
}
