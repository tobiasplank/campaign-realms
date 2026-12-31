/**
 * Who works on the same document right now: the pictures of the others, each
 * with the color their caret or frame has (planning entries, drawn maps).
 * Styles: collab.css.
 */
import { collabColorIndex, type LiveEditor } from '../../lib/realtime/live';
import { formatMessage } from '../../lib/ui/format';

interface CollabAvatarsProps {
  /** User ids; somebody with several open pages counts once */
  people: readonly string[];
  editors: readonly LiveEditor[];
  /** What a picture says, with `{name}` */
  label: string;
  /** For somebody whose name isn't known */
  someone: string;
}

const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

export default function CollabAvatars({ people, editors, label, someone }: CollabAvatarsProps) {
  return (
    <div className="flex -space-x-1.5">
      {[...new Set(people)].map((id) => {
        const editor = editors.find((one) => one.id === id);
        const text = formatMessage(label, { name: editor?.name || someone });
        return (
          <span key={id} className={`realm-collab-avatar realm-collab-slot-${collabColorIndex(id)}`} title={text} aria-label={text} role="img">
            {editor?.avatarUrl ? <img src={editor.avatarUrl} alt="" /> : initialsOf(editor?.name ?? '') || '?'}
          </span>
        );
      })}
    </div>
  );
}
