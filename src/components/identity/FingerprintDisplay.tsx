/** A key fingerprint as 12 groups of five digits (phase 12) */
import { fingerprintGroups } from '../../lib/crypto/fingerprint';

export default function FingerprintDisplay({ digits, label }: { digits: string; label: string }) {
  return (
    <figure className="space-y-1.5">
      <figcaption className="text-2xs font-semibold text-fg-muted">{label}</figcaption>
      <p className="grid grid-cols-4 gap-x-3 gap-y-1 rounded-lg border border-line-subtle bg-surface-sunken px-3 py-2 font-mono text-sm text-fg tracking-wider" aria-label={`${label}: ${fingerprintGroups(digits).join(' ')}`}>
        {fingerprintGroups(digits).map((group, index) => (
          <span key={index}>{group}</span>
        ))}
      </p>
    </figure>
  );
}
