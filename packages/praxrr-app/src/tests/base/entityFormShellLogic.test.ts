import { assertEquals } from '@std/assert';
import {
  extractFormActionError,
  interpretEntityFormActionResult,
  isEntityFormSaveDisabled,
  resolveEntitySubmitText,
  resolveEntityWriteLayer,
} from '#ui/form/entityFormShellLogic.ts';

Deno.test('resolveEntityWriteLayer returns base when writable and user otherwise', () => {
  assertEquals(resolveEntityWriteLayer(true), 'base');
  assertEquals(resolveEntityWriteLayer(false), 'user');
});

Deno.test('extractFormActionError extracts error, message, array errors, record errors, and falls back', () => {
  assertEquals(extractFormActionError({ error: '  Duplicate name  ' }, 'Fallback'), 'Duplicate name');
  assertEquals(extractFormActionError({ error: '   ', message: 'Conflict detected' }, 'Fallback'), 'Conflict detected');
  assertEquals(
    extractFormActionError({ errors: ['  First error ', '', 42, 'Second error'] }, 'Fallback'),
    'First error, Second error'
  );
  assertEquals(
    extractFormActionError({ errors: { name: ' Required ', pattern: 'Invalid regex', empty: '   ' } }, 'Fallback'),
    'Required, Invalid regex'
  );
  assertEquals(extractFormActionError(undefined, 'Fallback'), 'Fallback');
  assertEquals(extractFormActionError(null, 'Fallback'), 'Fallback');
  assertEquals(extractFormActionError('plain text', 'Fallback'), 'Fallback');
  assertEquals(extractFormActionError({ error: '   ', errors: [] }, 'Fallback'), 'Fallback');
  assertEquals(extractFormActionError({ errors: { a: '', b: 123 } }, 'Fallback'), 'Fallback');
});

Deno.test(
  'isEntityFormSaveDisabled gates edit mode on dirty state while create mode depends on validity and saving',
  () => {
    assertEquals(isEntityFormSaveDisabled({ mode: 'create', saving: false, isValid: true, dirty: false }), false);
    assertEquals(isEntityFormSaveDisabled({ mode: 'create', saving: false, isValid: false, dirty: true }), true);
    assertEquals(isEntityFormSaveDisabled({ mode: 'create', saving: true, isValid: true, dirty: true }), true);
    assertEquals(
      isEntityFormSaveDisabled({ mode: 'create', saving: false, deleting: true, isValid: true, dirty: true }),
      true
    );

    assertEquals(isEntityFormSaveDisabled({ mode: 'edit', saving: false, isValid: true, dirty: false }), true);
    assertEquals(isEntityFormSaveDisabled({ mode: 'edit', saving: false, isValid: true, dirty: true }), false);
    assertEquals(isEntityFormSaveDisabled({ mode: 'edit', saving: false, isValid: false, dirty: true }), true);
    assertEquals(isEntityFormSaveDisabled({ mode: 'edit', saving: true, isValid: true, dirty: true }), true);
    assertEquals(
      isEntityFormSaveDisabled({ mode: 'edit', saving: false, deleting: true, isValid: true, dirty: true }),
      true
    );
  }
);

Deno.test('resolveEntitySubmitText returns defaults and honors custom submit and saving labels', () => {
  assertEquals(resolveEntitySubmitText({ mode: 'create', saving: false }), 'Create');
  assertEquals(resolveEntitySubmitText({ mode: 'edit', saving: false }), 'Save Changes');
  assertEquals(resolveEntitySubmitText({ mode: 'create', saving: true }), 'Creating...');
  assertEquals(resolveEntitySubmitText({ mode: 'edit', saving: true }), 'Saving...');

  assertEquals(
    resolveEntitySubmitText({ mode: 'create', saving: false, submitText: 'Create Profile' }),
    'Create Profile'
  );
  assertEquals(resolveEntitySubmitText({ mode: 'edit', saving: false, submitText: 'Save' }), 'Save');
  assertEquals(resolveEntitySubmitText({ mode: 'create', saving: true, savingText: 'Saving...' }), 'Saving...');
});

Deno.test('interpretEntityFormActionResult handles failure, redirect, and pass-through outcomes', () => {
  assertEquals(
    interpretEntityFormActionResult({
      resultType: 'failure',
      data: { error: 'Name already exists' },
      successMessage: 'Saved!',
      errorFallback: 'Operation failed',
      resetOnRedirect: 'markClean',
    }),
    {
      toastType: 'error',
      toastMessage: 'Name already exists',
      resetDirty: null,
    }
  );

  assertEquals(
    interpretEntityFormActionResult({
      resultType: 'failure',
      data: undefined,
      successMessage: 'Saved!',
      errorFallback: 'Failed to delete',
      resetOnRedirect: 'markClean',
    }),
    {
      toastType: 'error',
      toastMessage: 'Failed to delete',
      resetDirty: null,
    }
  );

  assertEquals(
    interpretEntityFormActionResult({
      resultType: 'redirect',
      successMessage: 'Custom format created!',
      errorFallback: 'Operation failed',
      resetOnRedirect: 'markClean',
    }),
    {
      toastType: 'success',
      toastMessage: 'Custom format created!',
      resetDirty: 'markClean',
    }
  );

  assertEquals(
    interpretEntityFormActionResult({
      resultType: 'redirect',
      successMessage: 'Test case created!',
      errorFallback: 'Operation failed',
      resetOnRedirect: 'clear',
    }),
    {
      toastType: 'success',
      toastMessage: 'Test case created!',
      resetDirty: 'clear',
    }
  );

  assertEquals(
    interpretEntityFormActionResult({
      resultType: 'success',
      successMessage: 'Saved!',
      errorFallback: 'Operation failed',
      resetOnRedirect: 'markClean',
    }),
    {
      toastType: null,
      toastMessage: null,
      resetDirty: null,
    }
  );
});
