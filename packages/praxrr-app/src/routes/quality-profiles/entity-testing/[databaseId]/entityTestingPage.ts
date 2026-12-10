import type { components } from '#api/v1.d.ts';

export type EvaluateResponse = components['schemas']['EvaluateResponse'];
export type ReleaseEvaluation = components['schemas']['ReleaseEvaluation'];
export type MediaType = components['schemas']['MediaType'];

export const readOnlyMessage = 'Entity tests are read-only for this database.';
