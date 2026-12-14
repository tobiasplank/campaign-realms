import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROUTE_WORDS, parseFeedback, sanitizeBugReport, scrubQuotes, scrubRoute, scrubStack, scrubText, scrubUserAgent } from '../sanitize';

describe('scrubText', () => {
  it('removes ids, e-mails, tokens, keys and quoted content', () => {
    const text = scrubText(
      "Loading 01a240e4-26d7-79b3-b850-bfdd13a7bc1d failed for mara@example.test with token=abc123 and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig 'Mara the secret innkeeper' key " +
        'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZnaGlq 1234567 10.0.0.12 deadbeefcafebabe00',
      2000,
    );
    expect(text).not.toMatch(/01a240e4|mara@|abc123|eyJ|Mara the secret|QUJD|1234567|10\.0\.0\.12|deadbeef/);
    expect(text).toContain('<id>');
    expect(text).toContain('<email>');
    expect(text).toContain("'<text>'");
  });

  it('drops query strings and id segments of paths', () => {
    expect(scrubText('GET /api/campaigns/y73hj5bsbn/inventory?characters=a,b failed', 500)).toBe('GET /api/campaigns/:id/inventory?<params> failed');
  });

  it('replaces the segment after campaigns and characters, also without digits', () => {
    expect(scrubText('Loading /campaigns/abcdefghjk/world failed', 500)).toBe('Loading /campaigns/:id/world failed');
    expect(scrubText('at /characters/abcdefghjk/sheet', 500)).toBe('at /characters/:id/sheet');
  });

  it('keeps ordinary words and limits the length', () => {
    expect(scrubText('Cannot read properties of undefined', 500)).toBe('Cannot read properties of undefined');
    expect(scrubText('x'.repeat(50), 10)).toHaveLength(10);
  });
});

describe('scrubRoute', () => {
  it('keeps fixed words only', () => {
    expect(scrubRoute('/campaigns/y73hj5bsbn/shops?shop=01a240e4-26d7-79b3-b850-bfdd13a7bc1d')).toBe('/campaigns/:id/shops');
    expect(scrubRoute('/characters/01a240e4-26d7-79b3-b850-bfdd13a7bc1d/sheet#x')).toBe('/characters/:id/sheet');
    expect(scrubRoute('/Some Name/x')).toBe('/:id/:id');
    expect(scrubRoute('/campaigns/abcdefghjk/world')).toBe('/campaigns/:id/world');
  });

  it('knows every fixed word of the page routes', () => {
    const words = new Set<string>();
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory() && entry.name === 'api') continue;
        const name = entry.name.replace(/\.(astro|ts)$/, '');
        if (!name.startsWith('[') && name !== 'index') words.add(name);
        if (entry.isDirectory()) walk(join(dir, entry.name));
      }
    };
    walk(join(__dirname, '../../../pages'));
    expect([...words].filter((word) => !ROUTE_WORDS.has(word))).toEqual([]);
  });
});

describe('scrubQuotes', () => {
  it('pairs each quote with its own closing mark', () => {
    expect(scrubQuotes('Entry "Alpha\'s secret plan" not found')).toBe('Entry "<text>" not found');
    expect(scrubQuotes('It\'s broken: "Alpha" and more')).toBe('It\'s broken: "<text>" and more');
    expect(scrubQuotes('Eintrag „Alphas Plan“ fehlt')).toBe('Eintrag „<text>“ fehlt');
    expect(scrubQuotes("Entry 'Alpha's plan' missing")).toBe("Entry '<text>' missing");
    expect(scrubQuotes('Entry ‘Alpha’s plan’ missing')).toBe('Entry ‘<text>’ missing');
  });

  it('hides the rest of the line after a quote without partner', () => {
    expect(scrubQuotes('Entry "Alpha secret not found\nnext line')).toBe('Entry <text>\nnext line');
    expect(scrubQuotes("Can't load: 'Alpha secret")).toBe("Can't load: <text>");
  });

  it('keeps apostrophes inside words', () => {
    expect(scrubQuotes("Can't read properties of undefined")).toBe("Can't read properties of undefined");
  });
});

describe('scrubStack', () => {
  it('keeps frames without hosts and drops message lines', () => {
    const stack = 'Error: secret "Mara"\n    at load (http://localhost:4321/src/lib/shops/index.ts?v=123:10:5)\n    at async run (http://localhost:4321/x.js:1:1)';
    const result = scrubStack(stack);
    expect(result).toBe('at load (/src/lib/shops/index.ts?<params>:10:5)\nat async run (/x.js:1:1)');
  });
});

describe('reports', () => {
  it('sanitizes a whole report and needs some content', () => {
    const report = sanitizeBugReport({
      code: 'unhandled',
      message: 'Failed for "Bram Ironvein"',
      stack: 'at x (http://h/a.js:1:2)',
      route: '/campaigns/y73hj5bsbn/quests',
      version: '1.0.0',
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      locale: 'de',
      comment: 'Clicked save, mail me at a@b.de',
      errors: [{ message: 'id 01a240e4-26d7-79b3-b850-bfdd13a7bc1d', stack: '' }],
      extra: 'dropped',
    });
    expect(report).toEqual({
      code: 'unhandled',
      message: 'Failed for "<text>"',
      stack: 'at x (/a.js:1:2)',
      route: '/campaigns/:id/quests',
      version: '1.0.0',
      userAgent: 'Chrome 140 (Linux)',
      locale: 'de',
      comment: 'Clicked save, mail me at <email>',
      errors: [{ message: 'id <id>', stack: '' }],
    });
    expect(sanitizeBugReport({ route: '/x' })).toBeNull();
    expect(scrubUserAgent('curl/8')).toBe('Other (Other)');
  });

  it('parses feedback with and without contact', () => {
    expect(parseFeedback({ kind: 'idea', message: ' More maps ', anonymous: true, contact: 'me' })).toEqual({ kind: 'idea', message: 'More maps', contact: null, anonymous: true });
    expect(parseFeedback({ kind: 'praise', message: 'Nice', anonymous: false, contact: 'Discord: x' })?.contact).toBe('Discord: x');
    expect(parseFeedback({ kind: 'other', message: 'x', anonymous: true })).toBeNull();
    expect(parseFeedback({ kind: 'idea', message: '', anonymous: true })).toBeNull();
  });
});
