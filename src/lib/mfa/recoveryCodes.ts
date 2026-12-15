/**
 * MFA recovery codes: random XXXX-XXXX codes from an unambiguous alphabet
 * and their SHA-256 digests, the only form the server stores
 * (`user_recovery_codes`).
 */
const RECOVERY_CHARSET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Generates a single recovery code in the format XXXX-XXXX
 */
export function generateSingleRecoveryCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += RECOVERY_CHARSET[bytes[i] % RECOVERY_CHARSET.length];
  }
  for (let i = 4; i < 8; i++) {
    part2 += RECOVERY_CHARSET[bytes[i] % RECOVERY_CHARSET.length];
  }
  return `${part1}-${part2}`;
}

/**
 * Generates 8 unique recovery codes
 */
export function generateRecoveryCodes(count = 8): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    codes.add(generateSingleRecoveryCode());
  }
  return Array.from(codes);
}

/**
 * Calculates SHA-256 hex hash of a string
 */
export async function hashRecoveryCode(code: string): Promise<string> {
  const normalized = code.trim().toUpperCase();
  const encoder = new TextEncoder();
  const data = encoder.encode(normalized);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}
