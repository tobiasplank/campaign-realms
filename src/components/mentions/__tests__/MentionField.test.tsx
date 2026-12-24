/**
 * The writing field before its editor is loaded (MentionField.tsx): what is
 * typed meanwhile must reach the form instead of being lost.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { mentionToken } from '../../../lib/mentions';
import MentionField from '../MentionField';

const render = (value: string, waits = false) => renderToStaticMarkup(<MentionField label="Text" value={value} onChange={vi.fn()} waits={waits} />);

describe('MentionField before its editor is there', () => {
  it('is a real text field that takes and shows text', () => {
    expect(render('The messenger came at midnight.')).toMatch(/<textarea[^>]*>The messenger came at midnight\.<\/textarea>/);
    expect(render('')).toContain('<textarea');
    expect(render('')).not.toContain('readOnly');
    expect(render('', true)).toContain('<textarea');
  });

  it('holds a text with mentions back until the editor can draw them', () => {
    const html = render(`Ask ${mentionToken('world:01a2a900-974b-79ec-8363-84ffbb2ee298')} first`);
    expect(html).not.toContain('@[');
    expect(html).not.toContain('Ask');
    expect(html.toLowerCase()).toContain('readonly');
  });
});
