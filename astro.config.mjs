// @ts-check
import { cpSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import streamPressure from './scripts/stream-pressure.mjs';
import { buildNumbers, latestMigration } from './scripts/versions/git.ts';

// Build id the server sends on every SSE stream and the browser compares with
// its own, so open pages hear about a deploy (session one feedback plan, S0b).
// The deploy builds with GITHUB_SHA; every other build or dev start gets its own.
const buildId = (process.env.GITHUB_SHA ?? '').slice(0, 12).toLowerCase() || Date.now().toString(36);

// Version of the application, computed from the change entries (src/lib/versions/current.ts reads it)
const { app, minClient, parts, releases } = buildNumbers(import.meta.dirname);

/**
 * The server reads the default pictures of SRD entries from disk
 * (src/lib/srd/defaultPictures.ts). They go beside it, not into the public
 * files: an address per picture would tell what someone owns ([SEC-1]).
 * @type {import('astro').AstroIntegration}
 */
const srdPictures = {
  name: 'srd-pictures',
  hooks: {
    'astro:build:done': () => cpSync(new URL('src/data/srd-pictures/', import.meta.url), new URL('dist/server/data/srd-pictures/', import.meta.url), { recursive: true }),
  },
};

// https://astro.build/config
export default defineConfig({
  output: 'server',
  // Production runs behind Cloudflare and two Caddy proxies (infra repo,
  // roles ingress and realms). Only for this host does Astro trust
  // X-Forwarded-Host/-Proto, so Astro.url, email links and the CSRF origin
  // check see https://campaign-realms.eu instead of the internal http URL.
  security: {
    allowedDomains: [{ hostname: 'campaign-realms.eu', protocol: 'https' }],
  },
  // The editors for the values of an NPC became one page (plan 20261229_plan_npc_like_characters.md, phase 3)
  redirects: {
    '/campaigns/[publicId]/players/npcs/[npcId]/sheet': '/campaigns/[publicId]/players/npcs/[npcId]/edit',
    '/campaigns/[publicId]/players/npcs/[npcId]/statblock': '/campaigns/[publicId]/players/npcs/[npcId]/edit',
  },
  integrations: [react(), srdPictures, streamPressure()],
  adapter: node({
    mode: 'standalone',
  }),
  vite: {
    plugins: [tailwindcss()],
    define: {
      __REALM_BUILD__: JSON.stringify(buildId),
      __REALM_VERSION__: JSON.stringify(app),
      __REALM_MIN_CLIENT__: JSON.stringify(minClient),
      __REALM_PARTS__: JSON.stringify(parts),
      __REALM_RELEASES__: JSON.stringify(releases),
      __REALM_MIGRATION__: JSON.stringify(latestMigration(import.meta.dirname)),
    },
    // It finds its .wasm file beside itself, which a bundled copy of the dev server would not
    optimizeDeps: { exclude: ['@jsquash/webp'] },
    // Top-level await: the i18n core loads the page's dictionary before islands render (fix plan WP-25)
    // One list of browsers for the styles of pages and of parts loaded later, otherwise both ship their own copy of a file
    build: {
      target: 'es2022',
      cssTarget: ['chrome111', 'edge111', 'firefox114', 'safari16.4'],
      // Astro writes style files under 4 KB into the pages and deletes them. One that a part loads by its address
      // (`loadStyles`, src/lib/ui/lateStyles.ts) has to stay a file; scripts/perf/bundle.mjs checks that it is there.
      // Theme textures stay files too: a page loads only the one of its theme
      assetsInlineLimit: (file) => (/\.late\.([\w-]+\.)?css$|\/styles\/textures\//.test(file) ? false : undefined),
    },
  },
});
