/** "Advancement" next to a name: a level up or an entry waits */
import Icon from '../../base/Icon';

export default function AdvancementMarker({ label }: { label: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-2xs font-semibold text-gold">
      <Icon name="level-up" />
      {label}
    </span>
  );
}
