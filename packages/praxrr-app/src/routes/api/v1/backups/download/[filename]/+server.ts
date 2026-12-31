import { json, type RequestHandler } from '@sveltejs/kit';
import type { components } from '#api/v1.d.ts';
import { config } from '#config';
import { logger } from '#logger/logger.ts';
import { isValidBackupFilename } from '#server/backups/restore.ts';

type ErrorResponse = components['schemas']['ErrorResponse'];

function fail(status: number, error: string): Response {
  return json({ error } satisfies ErrorResponse, { status });
}

/**
 * GET /api/v1/backups/download/{filename}
 *
 * Stream a generated backup tarball for download. Session-only: API tokens are rejected by auth
 * middleware (`isSessionOnlyV1Path`) and guarded here as defense in depth.
 * Filename must match `backup-*.tar.gz` without path separators, `..`, or control characters.
 */
export const GET: RequestHandler<{ filename: string }> = async ({ params, locals }) => {
  if (locals?.principal?.kind === 'token') {
    return fail(401, 'Unauthorized');
  }

  const { filename } = params;

  if (!filename || !isValidBackupFilename(filename)) {
    return fail(400, 'Invalid filename');
  }

  const backupPath = `${config.paths.backups}/${filename}`;

  try {
    const stat = await Deno.lstat(backupPath);
    if (!stat.isFile) {
      return fail(404, 'Backup file not found');
    }

    const file = await Deno.readFile(backupPath);
    const asciiFilename = filename.replace(/[^\x20-\x7e]|"/g, '_');
    const encodedFilename = encodeURIComponent(filename);

    return new Response(file, {
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Disposition': `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodedFilename}`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) {
      return fail(404, 'Backup file not found');
    }
    await logger.error('Failed to read backup file for download', {
      source: 'BackupDownload',
      meta: { filename, error: err instanceof Error ? err.message : String(err) },
    });
    return fail(500, 'Failed to read backup file');
  }
};
