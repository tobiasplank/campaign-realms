/**
 * A page that must be deciphered (redesign, stage 8): some words are gone,
 * some crossed out, and strokes that say nothing shine through from the other
 * side. What is lost is not in the page at all; a screen reader hears the
 * same remains, with a gap for each loss.
 */
import { Fragment, useMemo } from 'react';
import { MentionText, useReadableParts } from '../mentions/mentions';
import { scrawl, scrawlSeed, scrawlSpoken, seededRandom, throughLines } from '../../lib/documents/scrawl';

/** What nobody but others may know, as a hole like every other */
const UNKNOWN = { kind: 'gone', width: 4 } as const;

export default function HardWriting({ text }: { text: string }) {
  const parts = useReadableParts(text);
  const { runs, through } = useMemo(() => {
    const random = seededRandom(scrawlSeed(text));
    return {
      runs: parts.map((part) => (part === null ? [UNKNOWN] : 'veil' in part ? part.veil : scrawl(part.text, random))),
      through: throughLines(Math.min(900, text.length), random),
    };
  }, [parts, text]);
  return (
    <div className="realm-ink-hard__page">
      <div className="realm-paper__text whitespace-pre-line">
        {runs.map((run, index) =>
          typeof run === 'string' ? (
            <MentionText key={index} inline text={`@[${run}]`} />
          ) : (
            <Fragment key={index}>
              <span className="sr-only">{scrawlSpoken(run)}</span>
              <span aria-hidden="true">
                {run.map((part, place) =>
                  part.kind === 'kept' ? (
                    <span key={place}>{part.text}</span>
                  ) : part.kind === 'struck' ? (
                    <s key={place} className="realm-ink-hard__struck">
                      {part.text}
                    </s>
                  ) : (
                    <span key={place} className="realm-ink-hard__gone" style={{ width: `${part.width}em` }} />
                  ),
                )}
              </span>
            </Fragment>
          ),
        )}
      </div>
      <div className="realm-ink-hard__through" aria-hidden="true" inert>
        <p className="realm-paper__text">{through}</p>
      </div>
    </div>
  );
}
