/**
 * Build of the local MCP server (plan 20261215_plan_claude_mcp_server.md,
 * M1): one Node file with the domain code of src/lib bundled in, so the
 * server uses exactly the parsers, crypto and rules of the browser.
 */
import type { ViteUserConfig } from 'vitest/config';
import { buildNumbers } from '../scripts/versions/git.ts';

const { app, assistantPackage, minClient } = buildNumbers(`${import.meta.dirname}/..`);

const config: ViteUserConfig = {
  root: import.meta.dirname,
  build: {
    ssr: 'src/main.ts',
    outDir: 'dist',
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'realm-mcp.mjs', codeSplitting: false } },
  },
  ssr: { noExternal: true, target: 'node' },
  define: {
    'import.meta.env.DEV': 'false',
    __REALM_VERSION__: JSON.stringify(app),
    __REALM_MIN_CLIENT__: JSON.stringify(minClient),
    __REALM_ASSISTANT_PACKAGE__: JSON.stringify(assistantPackage),
  },
};

export default config;
