import type { RequestHandler } from '@sveltejs/kit';
import { readiness } from '#server/health/probes.ts';

export const GET: RequestHandler = readiness;
