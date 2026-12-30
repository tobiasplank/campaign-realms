/** A key fingerprint as 12 groups of five digits (phase 12); `heading` shows its name above, on a surface of its own */
import { fingerprintGroups } from '../../lib/crypto/fingerprint';

export default function FingerprintDisplay({ digits, label, heading = false }: { digits: string; label: string; heading?: boolean }) {
  return (
    <figure>
      <figcaption className={heading ? 'mb-2 font-serif text-xl font-semibold' : 'sr-only'}>{label}</figcaption>
      <p
        className={`grid grid-cols-4 gap-x-3 gap-y-1 text-center font-serif text-lg font-semibold tabular-nums lining-nums ${heading ? 'realm-surface px-3 py-3' : 'py-1'}`}
        aria-label={`${label}: ${fingerprintGroups(digits).join(' ')}`}
      >
        {fingerprintGroups(digits).map((group, index) => (
          <span key={index}>{group}</span>
        ))}
      </p>
    </figure>
  );
}
