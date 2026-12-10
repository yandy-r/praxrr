import { UNSERIALIZABLE_VALUE } from './sanitizerPatterns.ts';
import { sanitizeLogMetaInternal } from './sanitizerTraversal.ts';

/**
 * Sanitize log metadata by redacting sensitive values and keys.
 *
 * @param meta - Value to sanitize.
 * @returns A sanitized copy with sensitive material redacted.
 */
export function sanitizeLogMeta(meta: unknown): unknown {
  try {
    return sanitizeLogMetaInternal(meta, new Set(), 0);
  } catch {
    return UNSERIALIZABLE_VALUE;
  }
}
