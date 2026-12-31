/**
 * What an area of the group counts, below its title (redesign, stage 9); on
 * phones with the actions that stand upon the painting elsewhere.
 */
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import HeaderPart from '../../presentation/HeaderPart';

export default function CountLine({ text, label, items }: { text: string; label: string; items: ActionMenuItem[] }) {
  return (
    <HeaderPart place="line">
      <span className="min-w-0 flex-1">{text}</span>
      {items.length > 0 && (
        <span className="-my-2 md:hidden">
          <ActionMenu label={label} items={items} />
        </span>
      )}
    </HeaderPart>
  );
}
