/** The sheet of a commoner with class levels, whole in its step or `brief` in the preview column (commonerBuild.tsx) */
import type { ComponentProps } from 'react';
import CharacterSheetView, { AbilityGrid, CombatStats } from '../../character/CharacterSheetView';
import styles from '../../../styles/sheet.late.css?url';

export { styles };

type SheetProps = Pick<ComponentProps<typeof CharacterSheetView>, 'sheet' | 'content' | 'labels' | 'dictionary'>;

export default function CommonerSheet({ brief = false, ...sheet }: SheetProps & { brief?: boolean }) {
  if (!brief) return <CharacterSheetView {...sheet} />;
  return (
    <div className="space-y-4">
      <AbilityGrid sheet={sheet.sheet} labels={sheet.labels} />
      <CombatStats sheet={sheet.sheet} labels={sheet.labels} dictionary={sheet.dictionary} />
    </div>
  );
}
