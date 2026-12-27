/**
 * Fetching a file of our own code that is not part of the page yet (plan
 * 20261221_plan_next_stage/04_audit_speed_and_structure.md, page sizes).
 * Chromium remembers for as long as the page is open that such a file could
 * not be loaded and never asks for it again, so only loading the page again
 * helps: views tell this failure apart from data they can simply ask for
 * once more.
 */
export class CodeFileError extends Error {}

export async function codeFile<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (err) {
    throw new CodeFileError('A file of the page could not be loaded', { cause: err });
  }
}
