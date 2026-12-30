/**
 * Local overrides manager: modified lookup, read/delta, and revert.
 */

export type { LastAction, OverrideEntity, OverridesSnapshot } from './types.ts';
export { buildLocallyModifiedLookup, listLocallyModifiedEntities } from './modified.ts';
export { getEditPageOverride } from './editPage.ts';
export { listOverrides } from './read.ts';
export { isOverrideRevertError, OverrideRevertError, revertEntityOverrides, undoLastAction } from './revert.ts';
