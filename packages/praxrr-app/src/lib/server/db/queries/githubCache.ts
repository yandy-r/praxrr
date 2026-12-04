import { db } from '../db.ts';

/**
 * Types for github_cache table
 */
export interface GitHubCache {
  cache_key: string;
  cache_type: string;
  data: string;
  created_at: string;
  expires_at: string;
}

export type GitHubCacheType = 'repo_info' | 'avatar' | 'releases';

/**
 * All queries for github_cache table
 */
export const githubCacheQueries = {
  /**
   * Get cached data by key (returns null if expired)
   */
  get(cacheKey: string): GitHubCache | null {
    const result = db.queryFirst<GitHubCache>(
      `SELECT * FROM github_cache
			 WHERE cache_key = ? AND expires_at > datetime('now')`,
      cacheKey
    );
    return result ?? null;
  },

  /**
   * Get cached data by key even if expired (for stale-while-revalidate)
   */
  getStale(cacheKey: string): GitHubCache | null {
    const result = db.queryFirst<GitHubCache>('SELECT * FROM github_cache WHERE cache_key = ?', cacheKey);
    return result ?? null;
  },

  /**
   * Check if cached data is expired
   */
  isExpired(cacheKey: string): boolean {
    const result = db.queryFirst<{ expired: number }>(
      `SELECT CASE WHEN expires_at <= datetime('now') THEN 1 ELSE 0 END as expired
			 FROM github_cache WHERE cache_key = ?`,
      cacheKey
    );
    return result?.expired === 1;
  },

  /**
   * Store data in cache with TTL (insert or replace)
   */
  set(cacheKey: string, cacheType: GitHubCacheType, data: string, ttlMinutes: number): void {
    db.execute(
      `INSERT OR REPLACE INTO github_cache (cache_key, cache_type, data, expires_at)
			 VALUES (?, ?, ?, datetime('now', '+' || ? || ' minutes'))`,
      cacheKey,
      cacheType,
      data,
      ttlMinutes
    );
  },

  /**
   * Delete a cached entry
   */
  delete(cacheKey: string): boolean {
    const affected = db.execute('DELETE FROM github_cache WHERE cache_key = ?', cacheKey);
    return affected > 0;
  },

  /**
   * Delete expired entries. With `graceMinutes > 0`, only rows that expired more than that long
   * ago are removed, so recently-expired rows stay available to stale-while-revalidate readers.
   */
  deleteExpired(graceMinutes = 0): number {
    if (!Number.isInteger(graceMinutes) || graceMinutes < 0) {
      throw new RangeError(`graceMinutes must be a non-negative integer, got ${graceMinutes}`);
    }
    return db.execute(
      `DELETE FROM github_cache WHERE expires_at <= datetime('now', '-' || ? || ' minutes')`,
      graceMinutes
    );
  },

  /**
   * Clear all cached entries
   */
  clear(): number {
    return db.execute('DELETE FROM github_cache');
  },
};
