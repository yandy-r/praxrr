/**
 * Application configuration singleton
 */

import { parseTrustedOrigins, parseTrustedProxy, type TrustedProxyConfig } from '#shared/security/index.ts';
import { parseOidcAllowlist, type OidcAllowlistPolicy } from '#auth/oidcAllowlist.ts';
import type { CookieSecureMode } from '#shared/security/types.ts';
import { logRotationLimitsFromMb, type LogRotationLimits } from '#logger/rotation.ts';
import { parseHistoryRetention, type HistoryRetentionConfig } from './historyRetention.ts';

export type AuthMode = 'on' | 'local' | 'off' | 'oidc';

/**
 * Parse the `PRAXRR_COOKIE_SECURE` env value into a {@link CookieSecureMode}. Pure and
 * unit-testable (no `Deno.env` access); invalid/empty/undefined values fall back to `auto`.
 */
export function parseCookieSecureMode(raw: string | undefined): CookieSecureMode {
  const v = (raw ?? 'auto').trim().toLowerCase();
  return (['auto', 'on', 'off'].includes(v) ? v : 'auto') as CookieSecureMode;
}

class Config {
  private basePath: string;
  public readonly timezone: string;
  public readonly port: number;
  public readonly host: string;
  public readonly authMode: AuthMode;
  public readonly cookieSecureMode: CookieSecureMode;
  public readonly validateInstances: boolean;
  public readonly pullOnStart: boolean;
  public readonly mcpEnabled: boolean;
  public readonly metricsEnabled: boolean;
  public readonly pullOnStartMaxConcurrency: number | null;
  public readonly pullOnStartTimeoutMs: number | null;
  /** Max Arr instances processed concurrently by sync preview fan-out (null = built-in default). */
  public readonly syncMaxConcurrency: number | null;
  /** Max Arr instances checked concurrently within a drift sweep chunk (null = built-in default). */
  public readonly driftMaxConcurrency: number | null;
  /** File-log rotation limits from PRAXRR_LOG_MAX_FILE_SIZE_MB / _MAX_FILES / _MAX_TOTAL_SIZE_MB. */
  public readonly logRotation: LogRotationLimits;
  /** Age/row-cap limits for job run, run detail and notification history (enforced by `history.cleanup`). */
  public readonly historyRetention: HistoryRetentionConfig;
  public readonly oidc: {
    discoveryUrl: string | null;
    clientId: string | null;
    clientSecret: string | null;
    /** Sign-in allowlist restricting which OIDC identities may sign in. */
    readonly allowlist: OidcAllowlistPolicy;
  };
  public readonly arrCredentialMasterKey: string | null;
  public readonly arrCredentialMasterKeyVersion: string | null;
  public readonly arrCredentialPreviousKeys: string | null;
  // WebAuthn / passkey config (only used when AUTH=on). rpId/origin are optional overrides;
  // when unset they are derived per-request from the Host / X-Forwarded-* headers.
  public readonly webauthnRpId: string | null;
  public readonly webauthnOrigin: string | null;
  public readonly webauthnRpName: string;
  public readonly webauthnChallengeTtlSeconds: number;
  /** Explicit public origins allowed for browser mutations, comma-separated in PRAXRR_TRUSTED_ORIGINS. */
  public readonly trustedOrigins: string[];
  // Explicit reverse-proxy trust allowlist. Never null; unset => { mode: 'unset', … }.
  // Forwarded request properties (X-Forwarded-For, etc.) are honored only from a peer in this list.
  public readonly trustedProxy: TrustedProxyConfig;

  constructor() {
    // Default base path logic:
    // 1. Check environment variable
    // 2. Fall back to directory containing the executable
    const envPath = Deno.env.get('APP_BASE_PATH');
    if (envPath) {
      this.basePath = envPath;
    } else {
      // Use the directory where the executable is located
      const execPath = Deno.execPath();
      const lastSlash = Math.max(execPath.lastIndexOf('/'), execPath.lastIndexOf('\\'));
      this.basePath = lastSlash > 0 ? execPath.substring(0, lastSlash) : '.';
    }

    // Timezone configuration:
    // 1. Check TZ environment variable
    // 2. Fall back to system timezone
    this.timezone = Deno.env.get('TZ') || Intl.DateTimeFormat().resolvedOptions().timeZone;

    // Server bind configuration
    this.port = parseInt(Deno.env.get('PORT') || '6868', 10);
    this.host = Deno.env.get('HOST') || '0.0.0.0';

    // Auth mode: 'on' (default), 'local', 'off', 'oidc'
    const auth = (Deno.env.get('AUTH') || 'on').toLowerCase();
    this.authMode = ['on', 'local', 'off', 'oidc'].includes(auth) ? (auth as AuthMode) : 'on';

    // Session cookie Secure intent: 'auto' (default), 'on', 'off'. Invalid/unset -> 'auto' (fail-safe).
    this.cookieSecureMode = parseCookieSecureMode(Deno.env.get('PRAXRR_COOKIE_SECURE'));

    const rawValidateInstances = Deno.env.get('PRAXRR_VALIDATE_INSTANCES')?.trim().toLowerCase();
    this.validateInstances = ['1', 'true', 'yes', 'on'].includes(rawValidateInstances || '');
    this.pullOnStart = Config.parseBooleanEnv(Deno.env.get('PULL_ON_START'));
    // MCP server endpoint (/api/v1/mcp). Enabled by default; set MCP_ENABLED=0|false|no|off to disable.
    this.mcpEnabled = Config.parseBooleanEnvWithDefault(Deno.env.get('MCP_ENABLED'), true);
    // Prometheus metrics endpoint (/api/v1/metrics). Disabled by default; set
    // METRICS_ENABLED=1|true|yes|on to enable.
    this.metricsEnabled = Config.parseBooleanEnv(Deno.env.get('METRICS_ENABLED'));
    this.pullOnStartMaxConcurrency = Config.parsePositiveIntEnv('PULL_ON_START_MAX_CONCURRENCY');
    this.pullOnStartTimeoutMs = Config.parsePositiveIntEnv('PULL_ON_START_TIMEOUT_MS');
    this.syncMaxConcurrency = Config.parsePositiveIntEnv('SYNC_MAX_CONCURRENCY');
    this.logRotation = logRotationLimitsFromMb({
      maxFileSizeMb: Config.parsePositiveIntEnv('PRAXRR_LOG_MAX_FILE_SIZE_MB'),
      maxFiles: Config.parsePositiveIntEnv('PRAXRR_LOG_MAX_FILES'),
      maxTotalSizeMb: Config.parsePositiveIntEnv('PRAXRR_LOG_MAX_TOTAL_SIZE_MB'),
    });
    this.driftMaxConcurrency = Config.parsePositiveIntEnv('DRIFT_MAX_CONCURRENCY');
    this.historyRetention = parseHistoryRetention((name) => Deno.env.get(name));

    // OIDC configuration (only used when AUTH=oidc)
    this.oidc = {
      discoveryUrl: Deno.env.get('OIDC_DISCOVERY_URL') || null,
      clientId: Deno.env.get('OIDC_CLIENT_ID') || null,
      clientSecret: Deno.env.get('OIDC_CLIENT_SECRET') || null,
      // Parsed once; fail-closed but NON-throwing so a malformed entry cannot brick boot
      // and Shield Check can surface it.
      allowlist: parseOidcAllowlist({
        subjects: Deno.env.get('OIDC_ALLOWED_SUBJECTS') ?? null,
        emails: Deno.env.get('OIDC_ALLOWED_EMAILS') ?? null,
        groups: Deno.env.get('OIDC_ALLOWED_GROUPS') ?? null,
        groupsClaim: Deno.env.get('OIDC_GROUPS_CLAIM') ?? null,
        allowAll: Deno.env.get('OIDC_ALLOW_ALL_USERS') ?? null,
      }),
    };

    this.arrCredentialMasterKey = Deno.env.get('ARR_CREDENTIAL_MASTER_KEY') || null;
    this.arrCredentialMasterKeyVersion = Deno.env.get('ARR_CREDENTIAL_MASTER_KEY_VERSION') || null;
    this.arrCredentialPreviousKeys =
      Deno.env.get('ARR_CREDENTIAL_PREVIOUS_KEYS') || Deno.env.get('ARR_CREDENTIAL_MASTER_KEYS') || null;

    // WebAuthn / passkey config. Empty/unset overrides resolve to null so the RP id and origin
    // are derived per-request (reverse-proxy friendly). See lib/server/webauthn/rp.ts.
    this.webauthnRpId = Deno.env.get('WEBAUTHN_RP_ID')?.trim() || null;
    this.webauthnOrigin = Deno.env.get('WEBAUTHN_ORIGIN')?.trim() || null;
    this.webauthnRpName = Deno.env.get('WEBAUTHN_RP_NAME')?.trim() || 'Praxrr';
    const challengeTtl = parseInt(Deno.env.get('WEBAUTHN_CHALLENGE_TTL_SECONDS') || '300', 10);
    this.webauthnChallengeTtlSeconds = Number.isFinite(challengeTtl) && challengeTtl > 0 ? challengeTtl : 300;
    this.trustedOrigins = parseTrustedOrigins(Deno.env.get('PRAXRR_TRUSTED_ORIGINS') ?? null);

    // Trusted-proxy allowlist. Parsed once; fail-closed but NON-throwing so a typo cannot
    // brick boot and Shield Check can still surface the invalid tokens.
    this.trustedProxy = Config.parseTrustedProxyEnv();
  }

  /** Parse the TRUSTED_PROXY env var into a structured allowlist. Never throws (malformed => deny trust). */
  private static parseTrustedProxyEnv(): TrustedProxyConfig {
    return parseTrustedProxy(Deno.env.get('TRUSTED_PROXY') ?? null);
  }

  /**
   * Parser service URL. Read lazily because the standalone launcher selects a
   * free port after this singleton's module may already have been evaluated.
   */
  get parserUrl(): string {
    const parserHost = Deno.env.get('PARSER_HOST') || 'localhost';
    const parserPort = Deno.env.get('PARSER_PORT') || '5000';
    return `http://${parserHost}:${parserPort}`;
  }

  /**
   * Get the server URL for display
   */
  get serverUrl(): string {
    const displayHost = this.host === '0.0.0.0' ? 'localhost' : this.host;
    return `http://${displayHost}:${this.port}`;
  }

  private static parseBooleanEnv(value: string | null | undefined): boolean {
    const normalized = value?.trim().toLowerCase();
    return ['1', 'true', 'yes', 'on'].includes(normalized || '');
  }

  /** Like {@link parseBooleanEnv} but treats an unset/empty value as `defaultValue` (for default-on flags). */
  private static parseBooleanEnvWithDefault(value: string | null | undefined, defaultValue: boolean): boolean {
    const normalized = value?.trim().toLowerCase();
    if (normalized === undefined || normalized === '') {
      return defaultValue;
    }
    return ['1', 'true', 'yes', 'on'].includes(normalized);
  }

  private static parsePositiveIntEnv(name: string): number | null {
    const raw = Deno.env.get(name);
    if (raw === undefined) {
      return null;
    }

    const normalized = raw.trim();
    if (normalized.length === 0) {
      return null;
    }

    if (!/^\d+$/.test(normalized)) {
      throw new Error(`Invalid value for ${name}: "${raw}". Expected a positive integer.`);
    }

    const parsed = Number.parseInt(normalized, 10);
    if (!Number.isSafeInteger(parsed)) {
      throw new Error(`Invalid value for ${name}: "${raw}". Expected a finite positive integer.`);
    }
    if (parsed <= 0) {
      throw new Error(`Invalid value for ${name}: "${raw}". Expected a value greater than 0.`);
    }

    return parsed;
  }

  /**
   * Initialize the configuration (create directories)
   * Must be called before using the config
   */
  async init(): Promise<void> {
    await Deno.mkdir(this.paths.logs, { recursive: true });
    await Deno.mkdir(this.paths.data, { recursive: true });
    await Deno.mkdir(this.paths.backups, { recursive: true });
    await Deno.mkdir(this.paths.databases, { recursive: true });
  }

  /**
   * Set the base path for the application
   */
  setBasePath(path: string): void {
    this.basePath = path;
  }

  /**
   * Application paths (relative to base)
   */
  readonly paths = {
    get base(): string {
      return config.basePath;
    },
    get logs(): string {
      return `${config.basePath}/logs`;
    },
    get logFile(): string {
      return `${config.basePath}/logs/app.log`;
    },
    get data(): string {
      return `${config.basePath}/data`;
    },
    get database(): string {
      return `${config.basePath}/data/praxrr.db`;
    },
    get databases(): string {
      return `${config.basePath}/data/databases`;
    },
    get backups(): string {
      return `${config.basePath}/backups`;
    },
    get plugins(): string {
      return Deno.env.get('PLUGINS_DIR')?.trim() || `${config.basePath}/plugins`;
    },
  };
}

export const config = new Config();
