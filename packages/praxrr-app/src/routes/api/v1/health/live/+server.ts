import type { RequestHandler } from '@sveltejs/kit';
import { liveness } from '$server/health/probes.ts';

export const GET: RequestHandler = liveness;
