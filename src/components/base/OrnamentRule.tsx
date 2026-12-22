/**
 * Base primitive: ornamental divider (React counterpart of OrnamentRule.astro).
 * Shows the active frame set's mark, or `label` (days, rounds) between two
 * strong lines in the theme colour: the one divider of streams, journal and
 * fight log (plan 20261221/02, 2.3).
 */
interface OrnamentRuleProps {
  label?: string;
  className?: string;
}

export default function OrnamentRule({ label, className }: OrnamentRuleProps) {
  return (
    <div role="separator" aria-label={label} className={['realm-rule', label && 'realm-rule--label', className].filter(Boolean).join(' ')}>
      {label ? <span className="realm-rule__label">{label}</span> : <span className="realm-rule__mark" aria-hidden="true" />}
    </div>
  );
}
