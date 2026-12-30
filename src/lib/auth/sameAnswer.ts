/**
 * Routes that take an email address of someone who is not signed in give
 * the same answer for every address, after the same time: sign-up, the
 * reset link and another confirmation mail. What happened is in the log,
 * without the address.
 */

/** Longer than a mail usually takes to be handed over */
export const ANSWER_AFTER_MS = 2_000;

/**
 * Waits exactly `ms`, however long the work takes. Gives what the work
 * answered, or null when it is still going on; it then ends on its own and
 * `late` hears what failed.
 */
export async function answerAfter<T extends { error: unknown }>(work: Promise<T>, late: (error: unknown) => void, ms = ANSWER_AFTER_MS): Promise<T | { error: unknown } | null> {
  let result: T | { error: unknown } | null = null;
  let answered = false;
  void work
    .catch((error: unknown) => ({ error }))
    .then((value) => {
      if (!answered) result = value;
      else if (value.error) late(value.error);
    });
  await new Promise((resolve) => setTimeout(resolve, ms));
  answered = true;
  return result;
}

/** Answers of the sign-in service that depend on the address: it has an account, or its mail could not go out (just now) */
export function dependsOnAddress(error: { code?: string; message?: string }): boolean {
  return ['user_already_exists', 'email_exists', 'over_email_send_rate_limit'].includes(error.code ?? '') || /already (been )?registered|error sending/i.test(error.message ?? '');
}
