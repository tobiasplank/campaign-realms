/**
 * Where a step of the settings leads when it is done: back to "Secure your
 * account" when it was opened from there, otherwise to its area. `secure` in
 * the address carries the steps done since then, so what was changed before,
 * or elsewhere, never counts as one of them (lib/auth/secureSteps.ts).
 */
export const SECURE_PATH = '/settings/secure';

export const SECURE_STEPS = ['everywhere', 'password', 'app', 'words'] as const;
export type SecureStep = (typeof SECURE_STEPS)[number];

/** The steps an address names, each once and in their order; anything else in it is dropped */
export const namedSteps = (value: string | null): SecureStep[] => {
  const named = value?.split('.') ?? [];
  return SECURE_STEPS.filter((step) => named.includes(step));
};

const nameSteps = (steps: readonly SecureStep[]): string => SECURE_STEPS.filter((step) => steps.includes(step)).join('.');

export const fromSecure = (path: string, done: readonly SecureStep[]): string => `${path}${path.includes('?') ? '&' : '?'}secure=${nameSteps(done)}`;
export const securePath = (done: readonly SecureStep[]): string => (done.length > 0 ? `${SECURE_PATH}?done=${nameSteps(done)}` : SECURE_PATH);
/** The way on from a step, with the step itself when it was done */
export const wayBack = (search: URLSearchParams, area: string, did?: SecureStep): string => (search.has('secure') ? securePath([...namedSteps(search.get('secure')), ...(did ? [did] : [])]) : area);
/** The address of this page with its search, for the way over the code page and back */
export const thisAddress = (): string => window.location.pathname + window.location.search;
