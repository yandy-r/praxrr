/**
 * Boundary validation for POST /api/v1/arr/adopt request bodies.
 */

import type { ManagedEntityType } from '#db/queries/arrManagedEntities.ts';
import { isRecord } from '#lib/server/trashguide/utils.ts';
import type { AdoptItem } from './adopt.ts';

type AdoptRequest =
  { action: 'scan'; instanceId: number } | { action: 'execute'; instanceId: number; items: AdoptItem[] };

type AdoptRequestParseResult = { ok: true; request: AdoptRequest } | { ok: false; error: string };

/** Upper bound on requested items; larger payloads are rejected with 400. */
export const MAX_ADOPT_ITEMS = 10000;

const ENTITY_TYPES: readonly ManagedEntityType[] = ['customFormat', 'qualityProfile', 'metadataProfile'];

function parseItems(value: unknown): AdoptItem[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ADOPT_ITEMS) return null;
  const items: AdoptItem[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) return null;
    const { id, name } = entry;
    const entityType = ENTITY_TYPES.find((type) => type === entry.entityType);
    if (!entityType || typeof id !== 'number' || !Number.isInteger(id) || id <= 0 || typeof name !== 'string') {
      return null;
    }
    items.push({ entityType, id, name });
  }
  return items;
}

/** Validate an already JSON-decoded adopt request body. */
export function parseAdoptRequest(body: unknown): AdoptRequestParseResult {
  if (!isRecord(body)) return { ok: false, error: 'Request body must be a JSON object' };

  const { instanceId, action } = body;
  if (typeof instanceId !== 'number' || !Number.isInteger(instanceId) || instanceId <= 0) {
    return { ok: false, error: 'instanceId is required' };
  }
  if (action === 'scan') return { ok: true, request: { action, instanceId } };
  if (action !== 'execute') return { ok: false, error: 'action must be "scan" or "execute"' };

  const items = parseItems(body.items);
  if (!items) {
    return {
      ok: false,
      error: `items must be an array of 1 to ${MAX_ADOPT_ITEMS} { entityType, id, name } entries`,
    };
  }
  return { ok: true, request: { action, instanceId, items } };
}
