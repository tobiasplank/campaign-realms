/**
 * ESLint configuration (audit fix plan WP-22, F-A10-6): TypeScript, React
 * hooks, accessibility (`eslint-plugin-jsx-a11y-x`, the maintained fork that
 * supports ESLint 10) and the project's hard rules that a pattern can catch
 * (AGENTS.md CODE-2, SEC-3, SEC-6, THEME-2, TYPE-1). `pnpm lint` runs it; CI
 * fails on any finding.
 */
import { defineConfig } from 'eslint/config';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y-x';
import astro from 'eslint-plugin-astro';

/** Palette utilities and arbitrary pixel sizes inside class strings (THEME-2, TYPE-1) */
const PALETTE = String.raw`\b(text|bg|border|from|to|via|ring|fill|stroke)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b`;
/** Raw colors: `bg-[#...]` in class strings, and the values of fill, stroke and the like (THEME-2) */
const ARBITRARY_COLOR = String.raw`-\[(#[0-9a-fA-F]{3,8}|(rgb|hsl|oklch)a?\()`;
const RAW_COLOR = String.raw`^(#[0-9a-fA-F]{3,8}$|(rgb|hsl|oklch)a?\()`;
const ARBITRARY_TEXT_SIZE = String.raw`\btext-\[\d+(px|rem)\]`;

const projectRules = {
  'no-restricted-syntax': [
    'error',
    { selector: `Literal[value=/${PALETTE}/]`, message: 'Use the semantic theme utilities (THEME-2).' },
    { selector: `TemplateElement[value.raw=/${PALETTE}/]`, message: 'Use the semantic theme utilities (THEME-2).' },
    { selector: `Literal[value=/${ARBITRARY_COLOR}/]`, message: 'Colors live in the stylesheets as custom properties (THEME-2).' },
    { selector: `TemplateElement[value.raw=/${ARBITRARY_COLOR}/]`, message: 'Colors live in the stylesheets as custom properties (THEME-2).' },
    { selector: `JSXAttribute[name.name=/^(fill|stroke|color|stopColor|stop-color|floodColor)$/] Literal[value=/${RAW_COLOR}/]`, message: 'Colors live in the stylesheets as custom properties (THEME-2).' },
    { selector: `Literal[value=/${ARBITRARY_TEXT_SIZE}/]`, message: 'Use the type scale (TYPE-1).' },
    { selector: `TemplateElement[value.raw=/${ARBITRARY_TEXT_SIZE}/]`, message: 'Use the type scale (TYPE-1).' },
    { selector: 'Literal[value=/\\p{Extended_Pictographic}/u]', message: 'No emojis; use <Icon> (ICON-1).' },
    { selector: 'TemplateElement[value.raw=/\\p{Extended_Pictographic}/u]', message: 'No emojis; use <Icon> (ICON-1).' },
    { selector: 'JSXText[value=/\\p{Extended_Pictographic}/u]', message: 'No emojis; use <Icon> (ICON-1).' },
    { selector: 'JSXText[value=/[A-Za-zÄÖÜäöüß]{2,}/]', message: 'User-facing text comes from the dictionaries (I18N-1).' },
    { selector: 'TSAsExpression > TSNeverKeyword', message: '`as never` is allowed only in tests (CODE-2).' },
    { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: 'Never render user text as HTML (SEC-6).' },
    {
      selector: "TSAsExpression > TSTypeReference[typeName.name='Record'][typeArguments.params.0.type='TSStringKeyword'][typeArguments.params.1.type='TSUnknownKeyword']",
      message: 'Narrow with isObject / objectWith (src/lib/validate.ts) or readJsonObject instead of casting (CODE-2, SEC-3).',
    },
    { selector: "CallExpression[callee.name='fetch']", message: 'Reach our API through apiFetch or fetchWire (src/lib/api), which name the version of the page (SEC-12).' },
    {
      selector: "CallExpression[callee.object.name='request'][callee.property.name=/^(json|formData|text|arrayBuffer)$/]",
      message: 'Read request bodies through the capped readers in src/lib/http.ts (SEC-3).',
    },
  ],
};

export default defineConfig(
  {
    ignores: [
      'dist/**',
      'mcp/dist/**',
      'scripts/srd/.cache/**',
      'scripts/srd/sources/**',
      'node_modules/**',
      '.astro/**',
      'src/types/supabase.generated.ts',
      'src/lib/icons/registry.generated.ts',
      'src/data/srd/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...astro.configs.recommended,
  {
    files: ['**/*.{ts,tsx,mts,cts,astro}'],
    rules: {
      // TypeScript itself reports undefined names; the core rule doesn't know the DOM, Node and Astro types
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' }],
    },
  },
  {
    // Astro's generated environment types are referenced the way Astro documents it
    files: ['src/env.d.ts'],
    rules: { '@typescript-eslint/triple-slash-reference': 'off' },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      // The classic hook rules; the React Compiler rules of the plugin's preset don't apply (no compiler in the build)
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    files: ['src/**/*.tsx'],
    plugins: { 'jsx-a11y-x': jsxA11y },
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: jsxA11y.configs.recommended.rules,
  },
  {
    files: ['src/**/*.{ts,tsx,astro}'],
    rules: {
      ...projectRules,
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['src/i18n/**', 'src/lib/icons/**'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    files: ['**/__tests__/**', '**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },
  {
    files: ['scripts/**/*.{js,mjs,cjs}', '*.{js,mjs,cjs}'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
    languageOptions: {
      globals: { process: 'readonly', console: 'readonly', URL: 'readonly', Buffer: 'readonly', __dirname: 'readonly', require: 'readonly', module: 'writable' },
    },
  },
);
