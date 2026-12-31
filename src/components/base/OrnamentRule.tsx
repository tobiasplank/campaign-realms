/**
 * Base primitive: painted line (React counterpart of OrnamentRule.astro), with
 * `label` a word in its middle (days, rounds): the one divider of streams,
 * journal and fight log (plan 20261221/02, 2.3).
 */
interface OrnamentRuleProps {
  label?: string;
  className?: string;
}

export default function OrnamentRule({ label, className }: OrnamentRuleProps) {
  return (
    <div role="separator" aria-label={label} className={['realm-rule', label && 'realm-rule--label', className].filter(Boolean).join(' ')}>
      {label && <span className="realm-rule__label">{label}</span>}
    </div>
  );
}
