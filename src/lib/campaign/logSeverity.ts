/**
 * Severities of campaign log entries. Apart from the log itself, because the
 * notifications of every page need only these (fix plan S8).
 */
export const LOG_SEVERITIES = ['error', 'warning', 'info'] as const;
export type LogSeverity = (typeof LOG_SEVERITIES)[number];

export const isLogSeverity = (value: unknown): value is LogSeverity => LOG_SEVERITIES.some((severity) => severity === value);
