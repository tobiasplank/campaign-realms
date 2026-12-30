/** A sign, a name and what it means: the rows of a shop's settings and of "More about this shop" (redesign) */
import Icon, { type IconName } from '../base/Icon';
import '../../styles/shops.css';

export default function SignWords({ icon, title, text, leads = false }: { icon: IconName; title: string; text?: string; leads?: boolean }) {
  return (
    <>
      <Icon name={icon} className="shrink-0 text-xl text-fg-secondary" />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-semibold text-fg">{title}</span>
        {text && <span className="block break-words text-2xs text-fg-secondary">{text}</span>}
      </span>
      {leads && <Icon name="chevron-right" className="shrink-0 text-xl text-fg-secondary" />}
    </>
  );
}
