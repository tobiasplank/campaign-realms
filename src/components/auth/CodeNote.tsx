/** What went wrong while an app is connected, above the buttons */
import Alert from '../base/Alert';
import { leadSentence } from '../../lib/ui/leadSentence';

export default function CodeNote({ text }: { text: string | null }) {
  if (!text) return null;
  const { title, text: more } = leadSentence(text);
  return (
    <Alert tone="warning" title={title} className="mt-4">
      {more}
    </Alert>
  );
}
