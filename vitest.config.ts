/**
 * Vitest configuration. Astro's tsconfig keeps JSX as is (`preserve`), so
 * React component tests need the automatic JSX runtime set here. Newer
 * versions of Node bring a session storage of their own, the one CI uses
 * doesn't: without it a test that forgot its own fails everywhere.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
  test: { execArgv: ['--no-experimental-webstorage'] },
});
