/**
 * A value of one version beside that of another (own content, redesign
 * stage 10): the words that differ stand out, the rest reads on as it is.
 * `alike` is said below when only the formatting differs, which the words don't show.
 */
import { changedPart, onlyFormattingDiffers, withoutMarks } from '../../lib/campaignContent/shownText';

export default function ChangedText({ text, against, empty, alike }: { text: string; against: string; empty: string; alike?: string }) {
  if (!text) return <>{empty}</>;
  const { before, changed, after } = changedPart(withoutMarks(text), withoutMarks(against));
  return (
    <>
      {before}
      {changed && <strong className="font-bold">{changed}</strong>}
      {after}
      {alike && onlyFormattingDiffers(text, against) && <span className="mt-1 block text-xs text-fg-secondary">{alike}</span>}
    </>
  );
}
