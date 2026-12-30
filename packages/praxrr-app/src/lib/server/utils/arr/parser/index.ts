/**
 * Release Title Parser
 * Client for the C# parser microservice with caching support
 */

export * from './types.ts';
export {
  parse,
  parseQuality,
  isParserHealthy,
  getParserVersion,
  refreshParserVersion,
  clearParserVersionCache,
  parseWithCache,
  parseWithCacheBatch,
  DEFAULT_PATTERN_MATCH_CACHE_MAX_AGE_DAYS,
  cleanupOldCacheEntries,
  type ParserCacheCleanupOptions,
  matchPatterns,
  matchPatternsBatch,
} from './client.ts';
