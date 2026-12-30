/**
 * New recovery codes to take along: as text for the clipboard and as a file.
 * Used by the settings (recoveryCodesDialog.ts) and the registration
 * (CodeChoice.tsx); browser only.
 */
export interface RecoveryCodeTexts {
  fileHeader?: string;
  fileFooter?: string;
}

const numbered = (codes: readonly string[]): string[] => codes.map((code, index) => `${index + 1}. ${code}`);

export const recoveryCodesText = (codes: readonly string[], { fileHeader = '', fileFooter = '' }: RecoveryCodeTexts): string => `${fileHeader}\n\n${numbered(codes).join('\n')}\n\n${fileFooter}`;

export function saveRecoveryCodes(codes: readonly string[], { fileHeader = '', fileFooter = '' }: RecoveryCodeTexts, now = new Date()): void {
  const lines = [fileHeader, '', ...numbered(codes), '', now.toISOString(), fileFooter];
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `campaign-realms-recovery-codes-${now.toISOString().slice(0, 10)}.txt`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
