/**
 * Base primitive: ornamental divider (React counterpart of OrnamentRule.astro).
 * Shows the active frame set's mark, or `label` between two small diamonds.
 */
interface OrnamentRuleProps {
  label?: string;
  className?: string;
}

export default function OrnamentRule({ label, className }: OrnamentRuleProps) {
  return (
    <div role="separator" aria-label={label} className={className ? `realm-rule ${className}` : 'realm-rule'}>
      {label ? <span className="realm-rule__label">{label}</span> : <span className="realm-rule__mark" aria-hidden="true" />}
    </div>
  );
}
