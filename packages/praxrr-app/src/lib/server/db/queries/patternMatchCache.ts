import { db } from '../db.ts';

const PATTERN_MATCH_CACHE_NAMESPACE_VERSION = 'v1';

/**
 * Build the namespace prefix for a parser behavior version (`v1:<encodedVersion>:`).
 */
export function getPatternMatchCacheNamespacePrefix(parserVersion: string): string {
  return `${PATTERN_MATCH_CACHE_NAMESPACE_VERSION}:${encodeURIComponent(parserVersion)}:`;
}

/**
 * Build the persisted namespace for a pattern set and parser behavior version.
 *
 * The table predates behavior-versioned parsers, so the namespace is stored in
 * its existing patterns_hash key. Encoding the version keeps separators
 * unambiguous while preserving the database schema and rollback compatibility.
 */
export function getPatternMatchCacheNamespace(parserVersion: string, patternsHash: string): string {
  return `${getPatternMatchCacheNamespacePrefix(parserVersion)}${patternsHash}`;
}

/**
 * Types for pattern_match_cache table
 */
export interface PatternMatchCache {
  title: string;
  patterns_hash: string;
  match_results: string;
  created_at: string;
}

/**
 * All queries for pattern_match_cache table
 */
export const patternMatchCacheQueries = {
  /**
   * Get cached match results for a title with specific patterns hash
   */
  get(title: string, patternsHash: string): PatternMatchCache | undefined {
    return db.queryFirst<PatternMatchCache>(
      'SELECT * FROM pattern_match_cache WHERE title = ? AND patterns_hash = ?',
      title,
      patternsHash
    );
  },

  /**
   * Get cached match results for multiple titles with specific patterns hash
   * Returns a map of title -> match_results JSON
   */
  getBatch(titles: string[], patternsHash: string): Map<string, string> {
    if (titles.length === 0) return new Map();

    const placeholders = titles.map(() => '?').join(',');
    const results = db.query<PatternMatchCache>(
      `SELECT title, match_results FROM pattern_match_cache WHERE patterns_hash = ? AND title IN (${placeholders})`,
      patternsHash,
      ...titles
    );

    const map = new Map<string, string>();
    for (const row of results) {
      map.set(row.title, row.match_results);
    }
    return map;
  },

  /**
   * Store match results in cache (insert or replace)
   */
  set(title: string, patternsHash: string, matchResults: string): void {
    db.execute(
      'INSERT OR REPLACE INTO pattern_match_cache (title, patterns_hash, match_results) VALUES (?, ?, ?)',
      title,
      patternsHash,
      matchResults
    );
  },

  /**
   * Store multiple match results in cache (batch insert)
   */
  setBatch(entries: Array<{ title: string; matchResults: string }>, patternsHash: string): void {
    if (entries.length === 0) return;

    // Use a transaction for batch insert
    const stmt = db.prepare(
      'INSERT OR REPLACE INTO pattern_match_cache (title, patterns_hash, match_results) VALUES (?, ?, ?)'
    );

    try {
      for (const entry of entries) {
        stmt.run(entry.title, patternsHash, entry.matchResults);
      }
    } finally {
      stmt.finalize();
    }
  },

  /**
   * Delete all entries whose namespace does not start with the current parser behavior version
   * prefix (`v1:<encodedVersion>:`). Uses `substr` for exact case-sensitive prefix matching so
   * `%` and `_` in encoded versions are never treated as SQL LIKE wildcards.
   */
  deleteOldVersions(currentVersion: string): number {
    if (currentVersion.length === 0) {
      return 0;
    }
    const prefix = getPatternMatchCacheNamespacePrefix(currentVersion);
    return db.execute('DELETE FROM pattern_match_cache WHERE substr(patterns_hash, 1, ?) != ?', prefix.length, prefix);
  },

  /**
   * Delete entries older than `days` days (based on `created_at`) to evict stale pattern-set
   * hashes under the current parser version. `days <= 0` or non-finite values are a no-op.
   */
  deleteOlderThan(days: number): number {
    if (!Number.isFinite(days) || days <= 0) {
      return 0;
    }
    return db.execute(`DELETE FROM pattern_match_cache WHERE created_at < datetime('now', '-' || ? || ' days')`, days);
  },

  /**
   * Clear all cached entries
   */
  clear(): number {
    return db.execute('DELETE FROM pattern_match_cache');
  },

  /**
   * Get cache stats
   */
  getStats(): { total: number; byHash: Record<string, number> } {
    const total = db.queryFirst<{ count: number }>('SELECT COUNT(*) as count FROM pattern_match_cache')?.count ?? 0;

    const hashCounts = db.query<{ patterns_hash: string; count: number }>(
      'SELECT patterns_hash, COUNT(*) as count FROM pattern_match_cache GROUP BY patterns_hash'
    );

    const byHash: Record<string, number> = {};
    for (const row of hashCounts) {
      byHash[row.patterns_hash] = row.count;
    }

    return { total, byHash };
  },
};
