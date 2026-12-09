import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
// Bundled at build time: the compiled binary has no repo files on disk, and the multi-file
// `docs/api/v1/openapi.yaml` has relative `$ref`s a client cannot resolve. `deno task bundle:api`
// regenerates this single-file spec from the YAML sources.
import bundledSpec from '../../../../../../praxrr-api/openapi.json' with { type: 'json' };

/**
 * GET /api/v1/openapi.json
 *
 * Return the bundled, self-contained OpenAPI specification.
 */
export const GET: RequestHandler = () => json(bundledSpec);
