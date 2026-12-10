import { clone, isLocalRepositorySource, refreshLocalRepositoryClone, resetToRemoteBranch } from '#utils/git/index.ts';
import { type TrashGuideFetchAction, TrashGuideFetcherError } from './types.ts';
import { toAbsolutePath } from './fetcherPaths.ts';

export async function syncRepository(params: {
  readonly repository_url: string;
  readonly local_path: string;
  readonly branch: string;
  readonly personal_access_token?: string;
}): Promise<TrashGuideFetchAction> {
  const repositoryUrl = params.repository_url.trim();
  if (!repositoryUrl) {
    throw new TrashGuideFetcherError('repository_url_invalid', 'Repository URL is required', false, {
      operation: 'clone',
      local_path: params.local_path,
    });
  }

  const stat = await Deno.stat(params.local_path).catch((error) => {
    if (error instanceof Deno.errors.NotFound) {
      return null;
    }
    throw error;
  });

  if (!stat) {
    try {
      await clone(repositoryUrl, params.local_path, params.branch, params.personal_access_token);
      return 'cloned';
    } catch (error) {
      throw classifyGitError(error, {
        operation: 'clone',
        repository_url: repositoryUrl,
        local_path: params.local_path,
        branch: params.branch,
      });
    }
  }

  if (!stat.isDirectory) {
    throw new TrashGuideFetcherError(
      'local_path_invalid',
      `Local path is not a directory: ${params.local_path}`,
      false,
      {
        local_path: params.local_path,
      }
    );
  }

  if (isLocalRepositorySource(repositoryUrl)) {
    try {
      await refreshLocalRepositoryClone(repositoryUrl, params.local_path);
      return 'updated';
    } catch (error) {
      throw classifyGitError(error, {
        operation: 'pull',
        repository_url: repositoryUrl,
        local_path: params.local_path,
        branch: params.branch,
      });
    }
  }

  const gitDirectory = await Deno.stat(toAbsolutePath(params.local_path, '.git')).catch((error) => {
    if (error instanceof Deno.errors.NotFound) {
      return null;
    }
    throw error;
  });
  if (!gitDirectory || !gitDirectory.isDirectory) {
    throw new TrashGuideFetcherError(
      'local_path_invalid',
      `Local path exists but is not a git repository: ${params.local_path}`,
      false,
      {
        local_path: params.local_path,
      }
    );
  }

  try {
    await resetToRemoteBranch(params.local_path, params.branch, {
      personalAccessToken: params.personal_access_token,
    });
  } catch (error) {
    throw classifyGitError(error, {
      operation: 'pull',
      repository_url: repositoryUrl,
      local_path: params.local_path,
      branch: params.branch,
    });
  }

  return 'updated';
}

export function classifyGitError(
  error: unknown,
  details: {
    readonly operation: 'clone' | 'checkout' | 'pull';
    readonly repository_url: string;
    readonly local_path: string;
    readonly branch: string;
  }
): TrashGuideFetcherError {
  if (error instanceof TrashGuideFetcherError) {
    return error;
  }

  const message = error instanceof Error ? error.message : String(error);
  const messageLower = message.toLowerCase();
  const baseDetails = {
    operation: details.operation,
    repository_url: details.repository_url,
    local_path: details.local_path,
    branch: details.branch,
  } as const;

  if (
    messageLower.includes('pathspec') ||
    messageLower.includes("couldn't find remote ref") ||
    messageLower.includes('remote branch') ||
    messageLower.includes('did not match any file') ||
    messageLower.includes('unknown revision') ||
    messageLower.includes('invalid refspec')
  ) {
    return new TrashGuideFetcherError(
      'git_ref_error',
      `Git branch/ref error for "${details.branch}": ${message}`,
      false,
      baseDetails,
      { cause: error instanceof Error ? error : undefined }
    );
  }

  if (
    messageLower.includes('authentication') ||
    messageLower.includes('personal access token') ||
    messageLower.includes('permission denied') ||
    messageLower.includes('access denied') ||
    messageLower.includes('repository not found')
  ) {
    return new TrashGuideFetcherError('git_auth_error', `Git authentication failed: ${message}`, true, baseDetails, {
      cause: error instanceof Error ? error : undefined,
    });
  }

  if (
    messageLower.includes('could not resolve host') ||
    messageLower.includes('failed to connect') ||
    messageLower.includes('network is unreachable') ||
    messageLower.includes('connection timed out') ||
    messageLower.includes('timed out') ||
    messageLower.includes('tls') ||
    messageLower.includes('eai_again')
  ) {
    return new TrashGuideFetcherError('git_network_error', `Git network failure: ${message}`, true, baseDetails, {
      cause: error instanceof Error ? error : undefined,
    });
  }

  if (messageLower.includes('repository url must be a valid github repository')) {
    return new TrashGuideFetcherError(
      'repository_url_invalid',
      `Invalid repository URL: ${message}`,
      false,
      baseDetails,
      { cause: error instanceof Error ? error : undefined }
    );
  }

  if (details.operation === 'pull') {
    return new TrashGuideFetcherError('git_pull_error', `Git pull failed: ${message}`, true, baseDetails, {
      cause: error instanceof Error ? error : undefined,
    });
  }

  return new TrashGuideFetcherError(
    'git_operation_failed',
    `Git ${details.operation} failed: ${message}`,
    true,
    baseDetails,
    {
      cause: error instanceof Error ? error : undefined,
    }
  );
}
