// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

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
  integrations: [react()],
  adapter: node({
    mode: 'standalone',
  }),
  vite: {
    plugins: [tailwindcss()],
    // Top-level await: the i18n core loads the page's dictionary before islands render (fix plan WP-25)
    build: { target: 'es2022' },
  },
});
