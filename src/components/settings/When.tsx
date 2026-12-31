/** A time in words (src/lib/ui/when.ts), in UTC until the page knows the reader's time zone */
import { useEffect, useState } from 'react';

interface WhenProps {
  at: string;
  /** When the page was made, so server and browser begin with the same words */
  now: string;
  words: (at: Date, now: Date, timeZone: string | undefined) => string;
}

export default function When({ at, now, words }: WhenProps) {
  const [here, setHere] = useState(false);
  useEffect(() => setHere(true), []);
  return <time dateTime={at}>{words(new Date(at), here ? new Date() : new Date(now), here ? undefined : 'UTC')}</time>;
}
