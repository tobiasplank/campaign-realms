/**
 * Styles of a part that loads later (plan 20261221_plan_next_stage/04_audit_speed_and_structure.md,
 * page sizes). Astro puts the styles of every part an island can load into
 * the page itself, also behind `import()`. A part behind `later` that takes
 * them by their address waits for them before it is there, so it never shows
 * without them and pages stay free of them:
 *
 *   import styles from './area.late.css?url';
 *   await loadStyles(styles);
 *
 * `area.late.css` imports `area.css`. Its name keeps it a file in the build
 * (`assetsInlineLimit` in astro.config.mjs); pages go on with `area.css`.
 */
export const loadStyles = (href: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => reject(new Error('styles'));
    // After the styles of the page, as if the page had brought them
    document.head.append(link);
  });
