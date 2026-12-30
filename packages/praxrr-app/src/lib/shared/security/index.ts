/**
 * Public surface of the Security Posture engine. Consumers import contracts, the engine,
 * the check registry, catalog, and {@link SECURITY_POSTURE_ENGINE_VERSION} from here.
 * Pure — safe to import from client and server alike, mirroring the `#shared/health/index.ts` barrel.
 */

export * from './types.ts';
export { CHECK_CATALOG } from './catalog.ts';
export { ALL_CHECKS, classifyHost, buildTransportRows } from './checks.ts';
export { classifyIpAddress, containsParsedIp, parseCidrToken, parseIpLiteral } from './ip.ts';
export { computeShieldReport } from './engine.ts';
export { parseTrustedProxy, isTrustedProxyPeer, type TrustedProxyConfig } from './trustedProxy.ts';
export { normalizeOrigin, parseTrustedOrigins } from './origin.ts';
