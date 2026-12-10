import type { PluginErrorResponse } from './presentation.ts';

export type LoadErrorKind = 'unauthorized' | 'request';

export interface ReloadSummary {
  discovered: number;
  registered: number;
  rejected: number;
  missing: number;
}

export interface LoadOptions {
  preserveOnFailure?: boolean;
  announceFailure?: boolean;
}

export function unauthorizedMessage(): string {
  return 'Your session is no longer authorized. Sign in again, then retry.';
}

export async function responseError(response: Response, fallback: string): Promise<string> {
  if (response.status === 401) return unauthorizedMessage();

  const body = (await response.json().catch(() => null)) as PluginErrorResponse | null;
  return body && typeof body.error === 'string' && body.error.length > 0 ? body.error : fallback;
}

export function reloadStatus(summary: ReloadSummary): string {
  return `Reload committed: ${summary.discovered} discovered, ${summary.registered} registered, ${summary.rejected} rejected, ${summary.missing} missing.`;
}
