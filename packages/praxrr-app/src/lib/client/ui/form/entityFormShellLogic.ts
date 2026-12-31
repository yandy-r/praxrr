export type EntityFormMode = 'create' | 'edit';
export type EntityWriteLayer = 'base' | 'user';
export type SaveRedirectResetStrategy = 'markClean' | 'clear';

/**
 * Resolves the target PCD op layer from the database's base-write permission.
 */
export function resolveEntityWriteLayer(canWriteToBase: boolean): EntityWriteLayer {
  return canWriteToBase ? 'base' : 'user';
}

/**
 * Extracts a human-readable error message from a SvelteKit form action failure payload.
 * Supports `{ error }`, `{ message }`, and `{ errors: string[] | Record<string, string> }`.
 */
export function extractFormActionError(data: unknown, fallback: string): string {
  if (!data || typeof data !== 'object') {
    return fallback;
  }

  const payload = data as { error?: unknown; message?: unknown; errors?: unknown };
  if (typeof payload.error === 'string' && payload.error.trim().length > 0) {
    return payload.error.trim();
  }

  if (typeof payload.message === 'string' && payload.message.trim().length > 0) {
    return payload.message.trim();
  }

  if (Array.isArray(payload.errors)) {
    const messages = payload.errors
      .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      .map((entry) => entry.trim());
    if (messages.length > 0) {
      return messages.join(', ');
    }
  }

  if (payload.errors && typeof payload.errors === 'object') {
    const messages = Object.values(payload.errors)
      .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      .map((entry) => entry.trim());
    if (messages.length > 0) {
      return messages.join(', ');
    }
  }

  return fallback;
}

/**
 * Computes whether the primary Save/Create button should be disabled.
 * Create mode is always dirty once initialized, so `!dirty` only gates edit mode.
 */
export function isEntityFormSaveDisabled(params: {
  mode: EntityFormMode;
  saving: boolean;
  deleting?: boolean;
  isValid: boolean;
  dirty: boolean;
}): boolean {
  return params.saving || Boolean(params.deleting) || !params.isValid || (params.mode === 'edit' && !params.dirty);
}

/**
 * Computes the visible label for the primary Save/Create button.
 */
export function resolveEntitySubmitText(params: {
  mode: EntityFormMode;
  saving: boolean;
  submitText?: string;
  savingText?: string;
}): string {
  if (params.saving) {
    if (params.savingText) {
      return params.savingText;
    }
    return params.mode === 'create' ? 'Creating...' : 'Saving...';
  }

  if (params.submitText) {
    return params.submitText;
  }
  return params.mode === 'create' ? 'Create' : 'Save Changes';
}

export interface ActionResultOutcome {
  toastType: 'error' | 'success' | null;
  toastMessage: string | null;
  resetDirty: SaveRedirectResetStrategy | null;
}

/**
 * Interprets a SvelteKit `use:enhance` ActionResult for save or delete actions.
 */
export function interpretEntityFormActionResult(params: {
  resultType: string;
  data?: unknown;
  successMessage: string;
  errorFallback: string;
  resetOnRedirect: SaveRedirectResetStrategy;
}): ActionResultOutcome {
  if (params.resultType === 'failure') {
    return {
      toastType: 'error',
      toastMessage: extractFormActionError(params.data, params.errorFallback),
      resetDirty: null,
    };
  }

  if (params.resultType === 'redirect') {
    return {
      toastType: 'success',
      toastMessage: params.successMessage,
      resetDirty: params.resetOnRedirect,
    };
  }

  return {
    toastType: null,
    toastMessage: null,
    resetDirty: null,
  };
}
