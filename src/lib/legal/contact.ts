/**
 * Operator contact for the imprint and the privacy policy. The details come
 * from the server environment (the .env on the realms container, REALMS_ENV in
 * the deploy), so no personal data sits in the repository:
 *
 *   LEGAL_NAME, LEGAL_ADDRESS (address lines separated by "|", for example
 *   "c/o Example | Main St 1 | 12345 Town"), LEGAL_EMAIL, LEGAL_PHONE (optional)
 *
 * Without LEGAL_ADDRESS the lines come from LEGAL_STREET, LEGAL_CITY and
 * LEGAL_COUNTRY.
 */

export interface LegalContact {
  name: string;
  addressLines: string[];
  email: string;
  phone: string;
}

type Env = Record<string, string | undefined>;

function readEnv(): Env {
  const runtime = typeof process !== 'undefined' ? process.env : {};
  return { ...(import.meta.env as Env), ...runtime };
}

const clean = (value: string | undefined): string => (value ?? '').trim();

/** The configured contact, or null while name or email are missing */
export function parseLegalContact(env: Env): LegalContact | null {
  const name = clean(env.LEGAL_NAME);
  const email = clean(env.LEGAL_EMAIL);
  if (!name || !email) return null;
  return {
    name,
    addressLines: (clean(env.LEGAL_ADDRESS) ? clean(env.LEGAL_ADDRESS).split('|') : [env.LEGAL_STREET, env.LEGAL_CITY, env.LEGAL_COUNTRY])
      .map(clean)
      .filter(Boolean),
    email,
    phone: clean(env.LEGAL_PHONE),
  };
}

export function getLegalContact(): LegalContact | null {
  return parseLegalContact(readEnv());
}

/** "tel:" target without spaces, slashes or dashes */
export const phoneHref = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, '')}`;
