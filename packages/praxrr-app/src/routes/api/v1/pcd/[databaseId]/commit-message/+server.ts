import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { logger } from '#logger/logger.ts';
import { listDraftEntityChanges } from '#pcd/ops/draftChanges.ts';
import { AIProviderError, generateCommitMessage, isAIEnabled } from '#utils/ai/client.ts';
import {
  describeSelectedChanges,
  type GenerateCommitMessageRequest,
  InvalidCommitMessageRequestError,
  parseGenerateCommitMessageRequest,
} from '#utils/ai/commitMessageInput.ts';
import { getDiff, isGitRepositoryRoot } from '#utils/git/index.ts';
import { parsePositiveInteger } from '#http/params.ts';

type CommitMessageResponse = components['schemas']['PcdCommitMessageResponse'];
type ErrorResponse = components['schemas']['PcdErrorResponse'];

function fail(status: number, error: string, code?: string): Response {
  const body: ErrorResponse = code ? { error, code } : { error };
  return json(body, { status });
}

/**
 * POST /api/v1/pcd/{databaseId}/commit-message
 *
 * Generate a commit message for the changes selected on the changes page.
 * Body: `{ opIds?: number[], files?: string[] }`. Draft ops are described from the app database;
 * selected working-tree files contribute their Git diff.
 */
export const POST: RequestHandler = async ({ params, request }) => {
  const databaseIdResult = parsePositiveInteger(params.databaseId, 'databaseId');
  if ('error' in databaseIdResult) return fail(400, databaseIdResult.error);
  const databaseId = databaseIdResult.value;

  const database = databaseInstancesQueries.getById(databaseId);
  if (!database) return fail(404, 'Database not found');

  if (!isAIEnabled()) {
    return fail(503, 'AI is not configured. Enable it in Settings > General.', 'ai_not_configured');
  }

  let selection: GenerateCommitMessageRequest;
  try {
    selection = parseGenerateCommitMessageRequest(await request.json().catch(() => null));
  } catch (error) {
    if (error instanceof InvalidCommitMessageRequestError) return fail(400, error.message);
    throw error;
  }

  try {
    const parts: string[] = [];

    if (selection.opIds.length > 0) {
      const described = describeSelectedChanges(listDraftEntityChanges(databaseId), selection.opIds);
      if (described) parts.push(described);
    }

    if (selection.files.length > 0) {
      // Never diff an enclosing parent repository for a copied local-path source without `.git`.
      if (!(await isGitRepositoryRoot(database.local_path))) {
        return fail(400, 'Repository is not a Git repository');
      }
      const diff = await getDiff(database.local_path, selection.files);
      if (diff.trim()) parts.push(diff);
    }

    if (parts.length === 0) return fail(400, 'No changes to generate message for');

    const body: CommitMessageResponse = { message: await generateCommitMessage(parts.join('\n\n')) };
    return json(body);
  } catch (error) {
    // Already logged by the AI client; its message carries no provider response text.
    if (error instanceof AIProviderError) return fail(502, error.message, 'ai_request_failed');

    await logger.error('Failed to generate commit message', {
      source: 'PcdCommitMessageApi',
      meta: { databaseId, error: error instanceof Error ? error.message : String(error) },
    });
    return fail(500, 'Failed to generate commit message');
  }
};
