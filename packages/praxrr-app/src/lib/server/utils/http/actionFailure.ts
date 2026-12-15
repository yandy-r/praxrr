import { fail, type ActionFailure } from '@sveltejs/kit';
import { logger } from '#logger/logger.ts';

/** Options for {@link internalActionFailure}. */
export interface InternalActionFailureOptions {
  /** Fixed, user-safe message returned to the form. Never derived from the error. */
  message: string;
  /** Logger source tag. */
  source: string;
  /** Extra non-sensitive log context (ids, actions). */
  meta?: Record<string, unknown>;
}

/**
 * Log a form-action failure through the sanitizing logger and return a 500 `fail` that carries
 * only a fixed message. Raw exception or writer error text (which can embed SQL or file paths)
 * stays in the server log and never reaches the client. The form-action counterpart of
 * `internalErrorResponse`.
 */
export async function internalActionFailure(
  error: unknown,
  options: InternalActionFailureOptions
): Promise<ActionFailure<{ error: string }>> {
  await logger.error(options.message, {
    source: options.source,
    meta: { ...options.meta, error },
  });
  return fail(500, { error: options.message });
}
