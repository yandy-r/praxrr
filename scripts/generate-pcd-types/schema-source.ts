/**
 * Schema SQL loading (GitHub raw fetch or local file) for the PCD type generator.
 */

import { SCHEMA_PATH, SCHEMA_REPO, SCHEMA_TOKEN_ENV_VARS } from './config.ts';

export function getGitHubHeaders(): HeadersInit {
  for (const envName of SCHEMA_TOKEN_ENV_VARS) {
    const token = Deno.env.get(envName)?.trim();
    if (token) {
      return {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github.raw',
      };
    }
  }

  return {};
}

export async function fetchSchemaFromGitHub(version: string): Promise<string> {
  const url = `https://raw.githubusercontent.com/${SCHEMA_REPO}/${version}/${SCHEMA_PATH}`;
  console.log(`Fetching schema from: ${url}`);

  const response = await fetch(url, { headers: getGitHubHeaders() });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403 || response.status === 404) {
      throw new Error(
        `Failed to fetch schema: ${response.status} ${response.statusText}. ` +
          'If the repository is private, set PRAXRR_SCHEMA_TOKEN (or GITHUB_TOKEN/GH_TOKEN).'
      );
    }
    throw new Error(`Failed to fetch schema: ${response.status} ${response.statusText}`);
  }

  return await response.text();
}

export async function loadSchemaFromFile(path: string): Promise<string> {
  try {
    await Deno.stat(path);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) {
      throw new Error(
        `Local schema file not found: ${path}\n` +
          'Pass --remote to fetch from GitHub instead, or correct the --local path.'
      );
    }
    throw new Error(`Unable to access local schema file ${path}: ${error}`);
  }

  console.log(`Loading schema from: ${path}`);
  return await Deno.readTextFile(path);
}
