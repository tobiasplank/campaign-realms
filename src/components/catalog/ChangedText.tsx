/**
 * A value of one version beside that of another (own content, redesign
 * stage 10): the words that differ stand out, the rest reads on as it is.
 */
import { changedPart, withoutMarks } from '../../lib/campaignContent/shownText';

export default function ChangedText({ text, against, empty }: { text: string; against: string; empty: string }) {
  if (!text) return <>{empty}</>;
  const { before, changed, after } = changedPart(withoutMarks(text), withoutMarks(against));
  return (
    <>
      {before}
      {changed && <strong className="font-bold">{changed}</strong>}
      {after}
    </>
  );
}
