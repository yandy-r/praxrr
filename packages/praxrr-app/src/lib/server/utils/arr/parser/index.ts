/**
 * Release Title Parser
 * Client for the C# parser microservice with caching support
 */

export * from './types.ts';
export { isParserHealthy, parseWithCacheBatch, cleanupOldCacheEntries, matchPatternsBatch } from './client.ts';
