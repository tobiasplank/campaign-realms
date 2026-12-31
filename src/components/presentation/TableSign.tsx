/**
 * The wooden sign that nothing is presented (plan 07b): three boards on two
 * ropes, on the abandoned stage of the page and, larger, on the second screen.
 * Every measure is in em, so whoever hangs it up decides its size with
 * `--sign`, its place with `--sign-top` and its ropes with `--sign-rope`.
 */
import '../../styles/table.css';

interface Props {
  /** One sentence in two lines, a line for each of the large boards */
  title: string;
  text: string;
  as?: 'h1' | 'h2';
  /** Something is presented now: the sign fades away */
  gone?: boolean;
}

export default function TableSign({ title, text, as: Title = 'h2', gone = false }: Props) {
  return (
    <div className="realm-sign" data-gone={gone || undefined} aria-hidden={gone || undefined}>
      <i className="realm-sign__rope" />
      <i className="realm-sign__rope" />
      <Title>
        {title.split('\n').map((line) => (
          <span key={line} className="realm-sign__board">
            {line}{' '}
          </span>
        ))}
      </Title>
      <p className="realm-sign__board">{text}</p>
    </div>
  );
}
