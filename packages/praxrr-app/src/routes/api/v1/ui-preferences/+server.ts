import { db } from '#db/db.ts';
import { userInterfacePreferencesQueries } from '#db/queries/user_interface_preferences.ts';
import { json } from '@sveltejs/kit';
import { internalErrorResponse } from '#http/internalError.ts';
import type { RequestHandler } from '@sveltejs/kit';
import type { UserInterfacePreference } from '#db/queries/user_interface_preferences.ts';
import { type SectionKey, type UiPreferenceMode } from '#shared/disclosure/sectionKeys.ts';
import {
  checkWriteRateLimit,
  detectConcurrencyConflict,
  parseSectionKey,
  parseStrictParam,
} from '../section-preferences/_helpers.ts';

type ErrorResponse = {
  error: string;
};

const LOG_SOURCE = 'ui-preferences';
const READ_FAILED_MESSAGE = 'Failed to read preference. Check the server logs for details.';
const SAVE_FAILED_MESSAGE = 'Unable to save preference. Check the server logs for details.';

type UiMode = UiPreferenceMode;

type UiPreferenceRecord = {
  section_key: string;
  mode: UiMode;
  updated_at: string | null;
  persisted: boolean;
};

const DEFAULT_MODE: UiMode = 'basic';
const RATE_LIMIT_EXCEEDED_MESSAGE = 'Too many preference updates in a short period. Please retry later.';

export const GET: RequestHandler = async ({ locals, url }) => {
  if (!locals.user && !locals.authBypass) {
    return json({ error: 'Unauthorized' } satisfies ErrorResponse, { status: 401 });
  }

  let sectionKey: SectionKey;
  try {
    sectionKey = parseSectionKey(url.searchParams.get('section_key'));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid section_key' }, { status: 400 });
  }

  let strict: boolean;
  try {
    strict = parseStrictParam(url.searchParams.get('strict'));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid strict query parameter' }, { status: 400 });
  }

  if (!hasPersistableUser(locals.user)) {
    return json(defaultPreference(sectionKey));
  }

  let preference: UserInterfacePreference | undefined;
  try {
    preference = userInterfacePreferencesQueries.getByUserIdAndSectionKey(locals.user.id, sectionKey);
  } catch (error) {
    return await internalErrorResponse(error, {
      message: READ_FAILED_MESSAGE,
      code: 'preference_read_failed',
      source: LOG_SOURCE,
      logMessage: 'Failed to read UI preference',
      meta: { userId: locals.user.id, sectionKey },
    });
  }

  if (!preference) {
    if (strict) {
      return json({ error: 'Preference not found' }, { status: 404 });
    }

    return json(defaultPreference(sectionKey));
  }

  return json(toUiPreferenceRecord(preference));
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
  if (!locals.user && !locals.authBypass) {
    return json({ error: 'Unauthorized' } satisfies ErrorResponse, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!isRecord(body)) {
    return json({ error: 'Invalid request body' }, { status: 400 });
  }

  let sectionKey: SectionKey;
  let mode: UiMode;
  let expectedUpdatedAt: string | null | undefined;

  try {
    sectionKey = parseSectionKey(body.section_key);
    mode = parseMode(body.mode);
    expectedUpdatedAt = parseExpectedUpdatedAt(body.expected_updated_at);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid request body' }, { status: 400 });
  }

  // API-token principals (id 0) and the AUTH=off / AUTH=local bypass principal (no user) have no
  // users row, so a write would fail the user_id FK: answer with the non-persisted default instead.
  if (!hasPersistableUser(locals.user)) {
    return json(defaultPreference(sectionKey));
  }

  const rateLimitError = checkWriteRateLimit(locals.user.id, sectionKey, RATE_LIMIT_EXCEEDED_MESSAGE);
  if (rateLimitError) {
    return json({ error: rateLimitError }, { status: 429 });
  }

  let existing: UserInterfacePreference | undefined;
  try {
    existing = userInterfacePreferencesQueries.getByUserIdAndSectionKey(locals.user.id, sectionKey);
  } catch (error) {
    return await internalErrorResponse(error, {
      message: READ_FAILED_MESSAGE,
      code: 'preference_read_failed',
      source: LOG_SOURCE,
      logMessage: 'Failed to load current UI preference',
      meta: { userId: locals.user.id, sectionKey },
    });
  }

  try {
    const optimisticConflict = detectConcurrencyConflict(existing, expectedUpdatedAt, 'preference');
    if (optimisticConflict) {
      return json({ error: optimisticConflict }, { status: 409 });
    }

    if (existing && existing.mode === mode) {
      return json(toUiPreferenceRecord(existing));
    }

    if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== null && existing && existing.mode !== mode) {
      const updated = applyConcurrentUpsert({
        userId: locals.user.id,
        sectionKey,
        mode,
        expectedUpdatedAt,
      });
      if (!updated) {
        return json({ error: 'Preference updated concurrently' }, { status: 409 });
      }

      return json(toUiPreferenceRecord(updated));
    }

    if (!existing || existing.mode !== mode) {
      const updated = upsertPreference(locals.user.id, sectionKey, mode);
      return json(toUiPreferenceRecord(updated));
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      return json({ error: 'Preference updated concurrently' }, { status: 409 });
    }

    return await internalErrorResponse(error, {
      message: SAVE_FAILED_MESSAGE,
      code: 'preference_save_failed',
      source: LOG_SOURCE,
      logMessage: 'Unable to save UI preference',
      meta: { userId: locals.user.id, sectionKey, mode },
    });
  }

  return json({ error: 'Preference update failed', code: 'preference_save_failed' }, { status: 500 });
};

/**
 * Only real users rows (id > 0) can own preferences. API-token principals use id 0, and the auth
 * bypass principal (AUTH=off, or AUTH=local from a local address) has no user at all.
 */
function hasPersistableUser(user: { id: number } | null): user is NonNullable<App.Locals['user']> {
  return user !== null && user.id > 0;
}

function parseMode(raw: unknown): UiMode {
  if (raw !== 'basic' && raw !== 'advanced') {
    throw new Error('mode is required and must be "basic" or "advanced"');
  }

  return raw;
}

function parseExpectedUpdatedAt(raw: unknown): string | null | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (raw === null) {
    return null;
  }
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new Error('expected_updated_at must be a nullable datetime string');
  }

  const normalized = raw.trim();
  if (Number.isNaN(Date.parse(normalized))) {
    throw new Error('expected_updated_at must be a valid datetime string');
  }

  return normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toUiPreferenceRecord(preference: UserInterfacePreference): UiPreferenceRecord {
  return {
    section_key: preference.sectionKey,
    mode: preference.mode,
    updated_at: preference.updatedAt,
    persisted: true,
  };
}

function defaultPreference(sectionKey: SectionKey): UiPreferenceRecord {
  return {
    section_key: sectionKey,
    mode: DEFAULT_MODE,
    updated_at: null,
    persisted: false,
  };
}

function upsertPreference(userId: number, sectionKey: SectionKey, mode: UiMode): UserInterfacePreference {
  return userInterfacePreferencesQueries.upsert({
    userId,
    sectionKey,
    mode,
  });
}

function applyConcurrentUpsert({
  userId,
  sectionKey,
  mode,
  expectedUpdatedAt,
}: {
  userId: number;
  sectionKey: SectionKey;
  mode: UiMode;
  expectedUpdatedAt: string;
}): UserInterfacePreference | null {
  const now = new Date().toISOString();
  const updatedRows = db.execute(
    `UPDATE user_interface_preferences
		 SET mode = ?, updated_at = ?
		 WHERE user_id = ? AND section_key = ? AND updated_at = ?`,
    mode,
    now,
    userId,
    sectionKey,
    expectedUpdatedAt
  );

  if (updatedRows === 0) {
    return null;
  }

  const updated = userInterfacePreferencesQueries.getByUserIdAndSectionKey(userId, sectionKey);
  return updated ?? null;
}
