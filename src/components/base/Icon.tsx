/**
 * Icon: React counterpart of Icon.astro for interactive islands.
 * Renders an icon from the local icon registry as inline SVG (currentColor, 1.25em default, min 16px).
 */
import { iconOf } from '../../lib/icons/known';
import type { IconName } from '../../lib/icons/registry.generated';

export type { IconName };

interface IconProps {
  name: IconName;
  size?: number | string;
  label?: string;
  className?: string;
}

export default function Icon({ name, size = '1.25em', label, className }: IconProps) {
  const icon = iconOf(name);
  if (!icon) return null;
  const dimension = typeof size === 'number' ? `${size}px` : size;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={icon.viewBox}
      width={dimension}
      height={dimension}
      className={className ? `realm-icon ${className}` : 'realm-icon'}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      // eslint-disable-next-line no-restricted-syntax -- the icon registry is built from the bundled icon sets, never from user text (SEC-6 exception)
      dangerouslySetInnerHTML={{ __html: icon.body }}
    />
  );
}
