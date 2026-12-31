/**
 * The level on a painted coin: while it plays it turns from the old level to
 * the new one in a glow of paint splashes. What is read out stands in the
 * heading beside it.
 */
import { useEffect, useRef, type CSSProperties } from 'react';
import { centerInk } from '../../../lib/ui/inkCenter';
import '../../../styles/level-up.css';

/** Ways of the splashes: spread by the golden angle, the same every time */
const splash = (index: number): CSSProperties => {
  const angle = index * 2.39996;
  const far = 0.55 + ((index * 37) % 75) / 100;
  return {
    '--x': (Math.cos(angle) * far).toFixed(2),
    '--y': (Math.sin(angle) * far * 0.85).toFixed(2),
    '--size': (0.5 + ((index * 53) % 90) / 100).toFixed(2),
    '--turn': `${((index * 97) % 500) - 250}deg`,
    '--late': `${(index * 31) % 90}ms`,
  } as CSSProperties;
};

/** A glow and splashes of paint around the middle of what they stand in */
export const Splashes = ({ count }: { count: number }) => (
  <span className="realm-splashes" aria-hidden="true">
    <span className="realm-splashes__glow" />
    {Array.from({ length: count }, (_, index) => (
      <i key={index} style={splash(index)} />
    ))}
  </span>
);

function Side({ level, old = false }: { level: number; old?: boolean }) {
  const figure = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (figure.current) void centerInk(figure.current);
  }, [level]);
  return (
    <span className="realm-coin__side" data-old={old || undefined}>
      <span ref={figure}>{level}</span>
    </span>
  );
}

export default function LevelCoin({ from, to }: { from: number; to: number }) {
  return (
    <div className="realm-coin" aria-hidden="true">
      <Splashes count={26} />
      <Side level={from} old />
      <Side level={to} />
    </div>
  );
}
