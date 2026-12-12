import { describe, expect, it } from 'vitest';
import { parseFeedback, sanitizeBugReport, scrubRoute, scrubStack, scrubText, scrubUserAgent } from '../sanitize';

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

  it('keeps ordinary words and limits the length', () => {
    expect(scrubText('Cannot read properties of undefined', 500)).toBe('Cannot read properties of undefined');
    expect(scrubText('x'.repeat(50), 10)).toHaveLength(10);
  });
});

describe('scrubRoute', () => {
  it('keeps fixed words only', () => {
    expect(scrubRoute('/campaigns/y73hj5bsbn/shops?shop=01a240e4-26d7-79b3-b850-bfdd13a7bc1d')).toBe('/campaigns/:id/shops');
    expect(scrubRoute('/characters/01a240e4-26d7-79b3-b850-bfdd13a7bc1d/sheet#x')).toBe('/characters/:id/sheet');
    expect(scrubRoute('/Some Name/x')).toBe('/:id/x');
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
