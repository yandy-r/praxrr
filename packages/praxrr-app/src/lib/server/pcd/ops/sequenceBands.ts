/**
 * `pcd_ops.sequence` bands. Each kind of base op lives in its own numeric band:
 *
 * - exported batch ops and legacy repo ops: their repo op number (1, 2, ...);
 * - YAML entity ops (synthetic, derived from entities/ on import): `YAML_SEQUENCE_BASE` and up,
 *   `YAML_SEQUENCE_STRIDE` apart per entity;
 * - base drafts: their own sequence plus `DRAFT_SEQUENCE_BASE`, added at load time only.
 *
 * Replay order is not the raw sequence: see `replayOrderForSequence`.
 */

/** First sequence of the YAML entity band. */
export const YAML_SEQUENCE_BASE = 4_000_000_000;

/** Sequence gap between consecutive YAML entities; keeps filenames and op order deterministic. */
export const YAML_SEQUENCE_STRIDE = 10_000;

/** Load-time offset that places base drafts after published base ops. */
export const DRAFT_SEQUENCE_BASE = 3_000_000_000;

/**
 * Shift that moves the YAML entity band below every repo op number. 2^33 keeps the whole band
 * negative for well over 400k entities and stays far inside Number.MAX_SAFE_INTEGER.
 */
const YAML_REPLAY_SHIFT = 2 ** 33;

/** Whether a published base op's sequence is a repo op number (not a synthetic YAML entity op). */
export function isRepoOpNumberSequence(sequence: number): boolean {
  return sequence < YAML_SEQUENCE_BASE;
}

/**
 * Replay order for a stored sequence. YAML entity ops replay BEFORE exported batch ops: exported
 * batches can reference entities those ops create (for example a profile score on a YAML custom
 * format), and the PCD cache enforces foreign keys. That is also the order every compiled cache
 * has used so far, because the app DB used to read sequences truncated to 32 bits, which made the
 * 4e9 band negative. Shifting the band explicitly keeps that order without the wraparound, which
 * turned positive (and collided with op numbers) past ~29.5k entities.
 *
 * A negative stored sequence can only be a YAML row written back from a 32-bit read (an import
 * rollback before full-width reads restored the wrapped value). Repo op numbers and ids are
 * positive, so unwrap it into its place in the band until the next import refreshes the row.
 */
export function replayOrderForSequence(sequence: number): number {
  if (sequence < 0) return sequence + 2 ** 32 - YAML_REPLAY_SHIFT;
  return sequence >= YAML_SEQUENCE_BASE ? sequence - YAML_REPLAY_SHIFT : sequence;
}
