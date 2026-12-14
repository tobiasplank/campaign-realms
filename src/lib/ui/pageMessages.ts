/**
 * Texts for plain page scripts (audit WP-06, F-A6-1): the server renders the
 * texts a script needs in its language into a `data-messages` attribute, and
 * the script reads them back, so scripts never import the dictionaries and
 * never fall back to English.
 */

const MAX_MESSAGES = 200;
const MAX_LENGTH = 2000;

/** Serializes flat texts for `data-messages` */
export const messagesAttribute = (messages: Readonly<Record<string, string>>): string => JSON.stringify(messages);

/** Parses `data-messages`: a flat object of strings, null on anything else */
export function parseMessages(value: string | null | undefined): Record<string, string> | null {
  if (!value || value.length > MAX_MESSAGES * MAX_LENGTH) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const entries = Object.entries(parsed);
  if (entries.length > MAX_MESSAGES) return null;
  const messages: Record<string, string> = {};
  for (const [key, text] of entries) {
    if (typeof text !== 'string' || text.length > MAX_LENGTH) return null;
    messages[key] = text;
  }
  return messages;
}

/** The texts the server rendered on the element with this id (empty when missing or damaged) */
export const pageMessages = (elementId: string): Record<string, string> => parseMessages(document.getElementById(elementId)?.dataset.messages) ?? {};
