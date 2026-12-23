/**
 * InfoDot: a small "i" button that opens the details of a value (ability,
 * save, skill, weapon) next to a surface that rolls on click. Placed by its
 * host: .realm-info-host--left (centered on the left, the host's content
 * moves aside) or --corner (top right). On surfaces that open their
 * details as a whole it is only a marker (`marker`) that lights up while the
 * surface is hovered; otherwise it lights up only when hovered itself, so
 * the reader sees where a click shows the details. Styled in global.css.
 */
import Icon from '../../base/Icon';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

export function InfoMarker({ className }: { className?: string }) {
  return (
    <span className={className ? `realm-info-dot realm-info-dot--marker ${className}` : 'realm-info-dot realm-info-dot--marker'} aria-hidden="true">
      <Icon name="info" />
    </span>
  );
}

export default function InfoDot({ label, onClick, className }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      className={className ? `realm-info-dot ${className}` : 'realm-info-dot'}
      aria-label={label}
      title={label}
      aria-haspopup="dialog"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      <Icon name="info" />
    </button>
  );
}
