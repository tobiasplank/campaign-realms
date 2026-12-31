/** The small paper before a quest or document in a list, loaded with the styles of the papers */
import type { PaperLook } from '../../lib/campaign/paperLook';
import { KindThumb } from '../documents/DocumentPaper';
import styles from '../../styles/present.late.css?url';

export { styles };

export default function PaperMark({ look }: { look: PaperLook }) {
  return <KindThumb look={look} />;
}
