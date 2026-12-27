import { describe, expect, it } from 'vitest';
import { codeFile, CodeFileError } from '../codeFile';

describe('codeFile', () => {
  it('hands over the file', async () => {
    expect(await codeFile(async () => ({ value: 1 }))).toEqual({ value: 1 });
  });

  it('names a missing file as one, whatever the browser says', async () => {
    await expect(codeFile(() => Promise.reject(new TypeError('Failed to fetch')))).rejects.toBeInstanceOf(CodeFileError);
  });
});
