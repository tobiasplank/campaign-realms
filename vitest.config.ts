/**
 * Vitest configuration. Astro's tsconfig keeps JSX as is (`preserve`), so
 * React component tests need the automatic JSX runtime set here.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
});
