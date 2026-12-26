interface PathExistsOptions {
  /** When false, a symlink counts as existing even if its target is missing. Defaults to true. */
  followSymlinks?: boolean;
}

/** Whether a path exists. Errors other than "not found" are rethrown. */
export async function pathExists(path: string, { followSymlinks = true }: PathExistsOptions = {}): Promise<boolean> {
  try {
    await (followSymlinks ? Deno.stat(path) : Deno.lstat(path));
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  }
}
