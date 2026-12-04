/**
 * Folder grouping for Sonarr and Radarr folder renames.
 *
 * Both editors were verified separately and rebuild the item path as
 * `rootFolderPath + <naming-format folder>` when `moveFiles: true`:
 * - Sonarr: `PUT /series/editor { seriesIds, rootFolderPath, moveFiles: true }`
 * - Radarr: `PUT /movie/editor { movieIds, rootFolderPath, moveFiles: true }`
 *
 * So each batch must contain only items whose current parent directory is exactly that path.
 * Matching by string prefix would relocate items between sibling roots (`/tv` vs `/tv4k`) or
 * nested roots (`/tv` vs `/tv/anime`). Batching by the Arr-reported root folder
 * (`movie.rootFolderPath`) would flatten items nested below the root
 * (`/movies/Collection/Movie` -> `/movies/Movie`).
 */

const DRIVE_ONLY = /^[A-Za-z]:$/;
const UNC_HOST_ONLY = /^\\\\[^\\/]+$/;

/**
 * Parent directory of a series or movie path, accepting `/` and `\` separators.
 * Returns null when the path has no parent folder the Arr editor could accept as a root.
 */
export function parentFolderOf(path: string): string | null {
  const trimmed = path.replace(/[\\/]+$/, '');
  const separatorIndex = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (separatorIndex < 0) return null;
  if (separatorIndex === 0) return trimmed[0];

  const parent = trimmed.slice(0, separatorIndex);
  if (DRIVE_ONLY.test(parent)) return `${parent}${trimmed[separatorIndex]}`;
  if (UNC_HOST_ONLY.test(parent)) return null;
  return parent;
}

/**
 * Batch items by exact parent folder. Items without a resolvable parent are returned in
 * `unresolved` so callers can report them instead of sending them to the Arr editor.
 */
export function groupByParentFolder<T extends { id: number; path?: string }>(
  items: readonly T[]
): { groups: Map<string, number[]>; unresolved: T[] } {
  const groups = new Map<string, number[]>();
  const unresolved: T[] = [];

  for (const item of items) {
    const parent = item.path ? parentFolderOf(item.path) : null;
    if (parent === null) {
      unresolved.push(item);
      continue;
    }
    const ids = groups.get(parent);
    if (ids) ids.push(item.id);
    else groups.set(parent, [item.id]);
  }

  return { groups, unresolved };
}

export interface FolderRenameActions {
  /** Arr editor call: move `ids` into `parentFolder` with `moveFiles: true`. */
  renameFolders(ids: number[], parentFolder: string): Promise<void>;
  /** Refresh call fired after a successful batch. */
  refresh(ids: number[]): Promise<unknown>;
}

/**
 * Rename folders batch-by-batch using each item's exact parent folder.
 * Unresolvable paths are skipped and reported in `errors`; per-batch failures are reported
 * without aborting the remaining batches. Returns the number of folders renamed.
 */
export async function renameFoldersByParent<T extends { id: number; title: string; path?: string }>(
  items: readonly T[],
  actions: FolderRenameActions,
  errors: string[]
): Promise<number> {
  const { groups, unresolved } = groupByParentFolder(items);

  for (const item of unresolved) {
    errors.push(
      `Skipped folder rename for "${item.title}": cannot determine parent folder of path "${item.path ?? ''}"`
    );
  }

  let foldersRenamed = 0;
  for (const [parentFolder, ids] of groups) {
    try {
      await actions.renameFolders(ids, parentFolder);
      foldersRenamed += ids.length;
      await actions.refresh(ids);
    } catch (error) {
      errors.push(
        `Failed to rename folders in ${parentFolder}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  return foldersRenamed;
}
