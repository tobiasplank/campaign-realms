/**
 * Title of a step inside an island of the sign-in pages (CodeChoice, the
 * vault, the reset with the recovery words), like Heading.astro there. It takes
 * the focus when the step follows another, so screen readers read on there.
 */
import { useEffect, useRef, type ReactNode } from 'react';

export default function StepTitle({ focus = false, as: Tag = 'h1', children }: { focus?: boolean; as?: 'h1' | 'h2'; children: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) title.current?.focus();
  }, [focus]);
  return (
    <Tag ref={title} tabIndex={-1} className={`font-serif font-medium text-balance text-heading outline-none ${Tag === 'h2' ? 'text-2xl' : ''}`}>
      {children}
    </Tag>
  );
}
