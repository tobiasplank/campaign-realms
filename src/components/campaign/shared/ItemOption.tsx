/**
 * One of several items to choose from (plan
 * 20261221_plan_next_stage/06_text_items.md, redesign step 19): picture,
 * name, facts and a check when it is chosen. Stands in a surface with the
 * role `radiogroup` around it.
 */
import type { ReactNode } from 'react';
import Icon from '../../base/Icon';
import { chooseByArrow } from '../../../lib/ui/choice-group';

interface ItemOptionProps {
  chosen: boolean;
  onChoose: () => void;
  picture: ReactNode;
  name: string;
  children?: ReactNode;
}

export default function ItemOption({ chosen, onChoose, picture, name, children }: ItemOptionProps) {
  return (
    <button type="button" role="radio" aria-checked={chosen} className="w-full text-left" onKeyDown={chooseByArrow} onClick={onChoose}>
      {picture}
      <span className="min-w-0 flex-1">
        <span className="realm-picture-rows__name">{name}</span>
        {children}
      </span>
      {chosen && <Icon name="check" className="shrink-0 text-xl text-gold" />}
    </button>
  );
}
