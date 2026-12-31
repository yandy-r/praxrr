/**
 * Scoped API tokens: legacy key migration, token-first
 * authentication in every authenticating mode, revocation/expiry, and the route scope policy.
 */

import { assert, assertEquals, assertFalse, assertMatch, assertNotEquals } from '@std/assert';
import { createHash } from 'node:crypto';
import type { RequestEvent } from '@sveltejs/kit';
import { config, type AuthMode } from '#config';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { migrateLegacyApiKey } from '#db/migrations/20261021_create_api_tokens.ts';
import { apiTokensQueries } from '#db/queries/apiTokens.ts';
import { usersQueries } from '#db/queries/users.ts';
import { sessionsQueries } from '#db/queries/sessions.ts';
import { createApiToken, hashApiToken, resolveApiToken, ApiTokenValidationError } from '#auth/apiTokens.ts';
import { getAuthState, isSessionOnlyV1Path } from '#auth/middleware.ts';
import { enforceTokenScope, requiredScopeFor } from '#auth/scopePolicy.ts';
import type { AuthPrincipal } from '#auth/principal.ts';
import { hasScope } from '#shared/auth/apiTokenScopes.ts';

function migratedTest(name: string, fn: () => Promise<void> | void): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/api-tokens-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });

      db.close();
      config.setBasePath(tempBasePath);

      try {
        await db.initialize();
        await runMigrations();
        await fn();
      } finally {
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

/** `config.authMode` is readonly; tests swap it and always restore. */
async function withAuthMode(mode: AuthMode, fn: () => Promise<void> | void): Promise<void> {
  const original = config.authMode;
  Object.defineProperty(config, 'authMode', { value: mode, configurable: true, writable: true });
  try {
    await fn();
  } finally {
    Object.defineProperty(config, 'authMode', { value: original, configurable: true, writable: true });
  }
}

function fakeEvent(
  path: string,
  headers: Record<string, string> = {},
  sessionCookie?: string,
  clientAddress = '203.0.113.10'
): RequestEvent {
  const url = new URL(`http://praxrr.test${path}`);
  return {
    url,
    request: new Request(url, { headers }),
    cookies: { get: (name: string) => (name === 'session' ? sessionCookie : undefined) },
    getClientAddress: () => clientAddress,
  } as unknown as RequestEvent;
}

/**
 * Migration 20261205 drops `auth_settings.api_key` at the end of the chain. `migrateLegacyApiKey`
 * runs inside 20261021, before that drop, so these tests put the column back to reproduce the
 * schema it actually sees.
 */
function restoreLegacyApiKeyColumn(): void {
  db.exec('ALTER TABLE auth_settings ADD COLUMN api_key TEXT');
}

migratedTest('migrateLegacyApiKey converts an existing key into a hashed legacy admin token', async () => {
  const legacyKey = 'abcd0123456789abcdef0123456789ef';
  usersQueries.create('admin', 'hash');
  restoreLegacyApiKeyColumn();
  db.execute('UPDATE auth_settings SET api_key = ? WHERE id = 1', legacyKey);

  await migrateLegacyApiKey();

  const row = db.queryFirst<{ token_hash: string; prefix: string; is_legacy: number; scopes: string; name: string }>(
    'SELECT token_hash, prefix, is_legacy, scopes, name FROM api_tokens'
  )!;
  assertEquals(row.token_hash, createHash('sha256').update(legacyKey).digest('hex'));
  assertEquals(row.prefix, 'abcd');
  assertEquals(row.is_legacy, 1);
  assertEquals(JSON.parse(row.scopes), ['admin']);
  assertEquals(row.name, 'Legacy API key');
  assertEquals(db.queryFirst<{ api_key: string | null }>('SELECT api_key FROM auth_settings')!.api_key, null);
  assert(apiTokensQueries.hasActiveLegacy());

  // The old key keeps authenticating, now via hash lookup.
  const resolved = resolveApiToken(legacyKey);
  assertEquals(resolved?.isLegacy, true);

  // Idempotent: a second run inserts nothing.
  await migrateLegacyApiKey();
  assertEquals(apiTokensQueries.list().length, 1);
});

migratedTest('migrateLegacyApiKey without users clears the key and creates no token', async () => {
  restoreLegacyApiKeyColumn();
  db.execute('UPDATE auth_settings SET api_key = ? WHERE id = 1', 'ffff0123456789abcdef0123456789ef');

  await migrateLegacyApiKey();

  assertEquals(apiTokensQueries.list().length, 0);
  assertEquals(db.queryFirst<{ api_key: string | null }>('SELECT api_key FROM auth_settings')!.api_key, null);
});

migratedTest('migrateLegacyApiKey with only OIDC users clears the key and creates no token', async () => {
  usersQueries.getOrCreateOidcUser('someone');
  restoreLegacyApiKeyColumn();
  db.execute('UPDATE auth_settings SET api_key = ? WHERE id = 1', 'eeee0123456789abcdef0123456789ef');

  await migrateLegacyApiKey();

  assertEquals(apiTokensQueries.list().length, 0);
  assertEquals(db.queryFirst<{ api_key: string | null }>('SELECT api_key FROM auth_settings')!.api_key, null);
});

migratedTest('migrateLegacyApiKey with an oidc:-prefixed local account (real hash) creates the token', async () => {
  const legacyKey = 'cdef0123456789abcdef0123456789ef';
  db.execute('INSERT INTO users (username, password_hash) VALUES (?, ?)', 'oidc:admin', 'bcrypt-hash');
  restoreLegacyApiKeyColumn();
  db.execute('UPDATE auth_settings SET api_key = ? WHERE id = 1', legacyKey);

  await migrateLegacyApiKey();

  const row = db.queryFirst<{ token_hash: string }>('SELECT token_hash FROM api_tokens')!;
  assertEquals(row.token_hash, createHash('sha256').update(legacyKey).digest('hex'));
  assertEquals(db.queryFirst<{ api_key: string | null }>('SELECT api_key FROM auth_settings')!.api_key, null);
});

migratedTest('createApiToken stores only the hash and a display prefix', () => {
  const { token, secret } = createApiToken({ name: '  Grafana  ', scopes: ['read', 'read'], expiresInDays: '30' });
  assertMatch(secret, /^prx_[a-f0-9]{64}$/);
  assertEquals(token.name, 'Grafana');
  assertEquals(token.prefix, secret.slice(0, 8));
  assertEquals(token.scopes, ['read']);
  assertEquals(token.status, 'active');
  assertMatch(token.expiresAt!, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

  const stored = db.queryFirst<{ token_hash: string }>('SELECT token_hash FROM api_tokens WHERE id = ?', token.id)!;
  assertEquals(stored.token_hash, hashApiToken(secret));
  assertFalse(JSON.stringify(apiTokensQueries.list()).includes(secret));
  assertFalse(JSON.stringify(apiTokensQueries.list()).includes(stored.token_hash));
});

migratedTest('createApiToken rejects invalid name, scopes, and expiry', () => {
  for (const input of [
    { name: '   ', scopes: ['read'], expiresInDays: null },
    { name: 'x'.repeat(65), scopes: ['read'], expiresInDays: null },
    { name: 'ok', scopes: [], expiresInDays: null },
    { name: 'ok', scopes: ['root'], expiresInDays: null },
    { name: 'ok', scopes: ['read'], expiresInDays: 7 },
  ]) {
    let thrown: unknown;
    try {
      createApiToken(input);
    } catch (error) {
      thrown = error;
    }
    assert(thrown instanceof ApiTokenValidationError, JSON.stringify(input));
  }
  assertEquals(createApiToken({ name: 'n', scopes: ['mcp'], expiresInDays: 'never' }).token.expiresAt, null);
});

for (const mode of ['on', 'oidc'] as const) {
  migratedTest(`getAuthState authenticates a valid token on /api/v1 paths under AUTH=${mode}`, async () => {
    usersQueries.create('admin', 'hash');
    const { token, secret } = createApiToken({ name: 'metrics', scopes: ['read'], expiresInDays: null });

    await withAuthMode(mode, () => {
      const header = getAuthState(fakeEvent('/api/v1/metrics', { 'X-Api-Key': secret }));
      assertEquals(header.user?.id, 0);
      assertEquals(header.principal?.kind, 'token');
      if (header.principal?.kind === 'token') {
        assertEquals(header.principal.tokenId, token.id);
        assertEquals(header.principal.scopes, ['read']);
      }

      const query = getAuthState(fakeEvent(`/api/v1/metrics?apikey=${secret}`));
      assertEquals(query.principal?.kind, 'token');

      // Tokens never authenticate page routes or form actions.
      const page = getAuthState(fakeEvent('/settings/security', { 'X-Api-Key': secret }));
      assertEquals(page.user, null);
      assertEquals(page.principal, null);

      // Tokens only authenticate /api/v1/* excluding session-only endpoints such as backup downloads.
      for (const sessionOnlyPath of [
        '/api/v1/backups/download',
        '/api/v1/backups/download/backup-2026-01-01-000000.tar.gz',
        '/api/backups/download/backup-2026-01-01-000000.tar.gz',
        '/api/databases/1/changes',
      ]) {
        const deniedHeader = getAuthState(fakeEvent(sessionOnlyPath, { 'X-Api-Key': secret }));
        assertEquals(deniedHeader.user, null, sessionOnlyPath);
        assertEquals(deniedHeader.principal, null, sessionOnlyPath);

        const deniedQuery = getAuthState(fakeEvent(`${sessionOnlyPath}?apikey=${secret}`));
        assertEquals(deniedQuery.user, null, `${sessionOnlyPath}?apikey`);
        assertEquals(deniedQuery.principal, null, `${sessionOnlyPath}?apikey`);
      }

      // Even an admin token cannot authenticate session-only backup downloads.
      const adminToken = createApiToken({ name: `admin-${mode}`, scopes: ['admin'], expiresInDays: null });
      const adminBackup = getAuthState(
        fakeEvent('/api/v1/backups/download/backup-2026-01-01-000000.tar.gz', { 'X-Api-Key': adminToken.secret })
      );
      assertEquals(adminBackup.user, null);
      assertEquals(adminBackup.principal, null);

      // A valid session cookie still authenticates backup downloads (even if X-Api-Key is also sent).
      const userId =
        mode === 'oidc' ? usersQueries.getOrCreateOidcUser('backup-sub') : usersQueries.getByUsername('admin')!.id;
      const sessionToken = sessionsQueries.create(userId, 1);
      const sessionBackup = getAuthState(
        fakeEvent(
          '/api/v1/backups/download/backup-2026-01-01-000000.tar.gz',
          { 'X-Api-Key': adminToken.secret },
          sessionToken
        )
      );
      assertEquals(sessionBackup.user?.id, userId);
      assertEquals(sessionBackup.principal?.kind, 'session');

      const invalid = getAuthState(fakeEvent('/api/v1/metrics', { 'X-Api-Key': 'prx_nottherightsecret' }));
      assertEquals(invalid.user, null);
      assertEquals(invalid.principal, null);
    });

    const used = apiTokensQueries.list().find((row) => row.id === token.id)!;
    assertNotEquals(used.lastUsedAt, null);
  });
}

migratedTest('getAuthState rejects revoked and expired tokens', async () => {
  usersQueries.create('admin', 'hash');
  const revoked = createApiToken({ name: 'revoked', scopes: ['admin'], expiresInDays: null });
  const expired = createApiToken({ name: 'expired', scopes: ['admin'], expiresInDays: 30 });

  await withAuthMode('on', () => {
    assertEquals(getAuthState(fakeEvent('/api/v1/x', { 'X-Api-Key': revoked.secret })).principal?.kind, 'token');
    assert(apiTokensQueries.revoke(revoked.token.id));
    assertFalse(apiTokensQueries.revoke(revoked.token.id));
    assertEquals(getAuthState(fakeEvent('/api/v1/x', { 'X-Api-Key': revoked.secret })).principal, null);

    db.execute("UPDATE api_tokens SET expires_at = datetime('now', '-1 minute') WHERE id = ?", expired.token.id);
    assertEquals(getAuthState(fakeEvent('/api/v1/x', { 'X-Api-Key': expired.secret })).principal, null);
  });

  const statuses = Object.fromEntries(apiTokensQueries.list().map((row) => [row.name, row.status]));
  assertEquals(statuses, { revoked: 'revoked', expired: 'expired' });
  assertEquals(apiTokensQueries.countActive(), 0);
});

migratedTest('touchLastUsed throttles writes to once per 60 seconds', () => {
  const { token } = createApiToken({ name: 't', scopes: ['read'], expiresInDays: null });
  db.execute("UPDATE api_tokens SET last_used_at = datetime('now', '-30 seconds') WHERE id = ?", token.id);
  const before = apiTokensQueries.list()[0].lastUsedAt;
  apiTokensQueries.touchLastUsed(token.id);
  assertEquals(apiTokensQueries.list()[0].lastUsedAt, before);

  db.execute("UPDATE api_tokens SET last_used_at = datetime('now', '-5 minutes') WHERE id = ?", token.id);
  const stale = apiTokensQueries.list()[0].lastUsedAt;
  apiTokensQueries.touchLastUsed(token.id);
  assertNotEquals(apiTokensQueries.list()[0].lastUsedAt, stale);
});

Deno.test('requiredScopeFor maps routes to scopes and fails closed', () => {
  const cases: [string, string, string][] = [
    ['GET', '/api/v1/metrics', 'read'],
    ['HEAD', '/api/v1/arr/library', 'read'],
    ['GET', '/api/v1/arr/library', 'read'],
    ['GET', '/api/v1/arr/releases', 'admin'],
    ['HEAD', '/api/v1/arr/releases', 'admin'],
    ['GET', '/api/v1/mcp', 'mcp'],
    ['POST', '/api/v1/mcp', 'mcp'],
    ['GET', '/api/v1/events', 'read'],
    ['HEAD', '/api/v1/events', 'read'],
    ['POST', '/api/v1/events', 'admin'],
    ['GET', '/api/v1/eventsx', 'read'],
    ['POST', '/api/v1/sync/preview', 'read'],
    ['POST', '/api/v1/goals/preview', 'read'],
    ['POST', '/api/v1/simulate/score', 'admin'],
    ['POST', '/api/v1/simulate/impact', 'admin'],
    ['POST', '/api/v1/entity-testing/evaluate', 'admin'],
    ['POST', '/api/v1/sync/preview/preview_1_2_abc/apply', 'sync:apply'],
    ['POST', '/api/v1/trash-guide/sources/3/sync', 'sync:apply'],
    ['POST', '/api/v1/goals/apply', 'sync:apply'],
    ['POST', '/api/v1/pcd/1/snapshots/9/rollback', 'sync:apply'],
    ['GET', '/api/v1/pcd/1/overrides', 'read'],
    ['GET', '/api/v1/pcd/1/incoming/preview', 'read'],
    ['POST', '/api/v1/pcd/1/overrides/undo', 'admin'],
    ['POST', '/api/v1/pcd/1/overrides/customFormat/Foo/revert', 'admin'],
    ['POST', '/api/v1/canary/rollouts', 'sync:apply'],
    ['POST', '/api/v1/canary/rollouts/4/proceed', 'sync:apply'],
    ['POST', '/api/v1/canary/rollouts/4/abort', 'sync:apply'],
    ['GET', '/api/v1/search', 'read'],
    ['GET', '/api/v1/ui-preferences/command-palette-recents', 'read'],
    ['PUT', '/api/v1/ui-preferences/command-palette-recents', 'admin'],
    // Drift remediation: reconcile is a dry-run preview; suppression/policy writes are admin.
    ['POST', '/api/v1/drift/7/reconcile', 'read'],
    ['GET', '/api/v1/drift/7/remediation-policy', 'read'],
    ['PUT', '/api/v1/drift/7/remediation-policy', 'admin'],
    ['PUT', '/api/v1/drift/7/suppression', 'admin'],
    ['POST', '/api/v1/drift/7', 'admin'],
    // Anchored segments: siblings and deeper paths do not inherit a weaker scope.
    ['POST', '/api/v1/sync/preview/x/apply/extra', 'admin'],
    ['POST', '/api/v1/goals/preview-and-apply', 'admin'],
    ['POST', '/api/v1/mcpx', 'admin'],
    ['DELETE', '/api/v1/sync/preview/abc', 'admin'],
    ['PUT', '/api/v1/canary/settings', 'admin'],
    ['POST', '/api/v1/goals/reconcile', 'admin'],
    ['POST', '/api/v1/drift/7/reconcile/extra', 'admin'],
    ['PUT', '/api/v1/drift/7/reconcile', 'admin'],
    ['POST', '/api/v1/unknown', 'admin'],
    ['POST', '/api/v1/pcd/1/commit-message', 'admin'],
    ['GET', '/api/v1/pcd', 'read'],
    ['GET', '/api/v1/pcd/1/changes', 'admin'],
    ['HEAD', '/api/v1/pcd/1/commits', 'admin'],
    ['GET', '/api/v1/pcd/1/commits/', 'admin'],
    ['GET', '/api/v1/pcd/1/commits/extra', 'read'],
    ['GET', '/api/v1/regex101/GMV8jd%2F1', 'read'],
    ['GET', '/api/v1/tmdb/search', 'read'],
    ['POST', '/api/v1/tmdb/test', 'admin'],
    ['GET', '/api/v1/github/avatar/octocat', 'read'],
  ];
  for (const [method, path, scope] of cases) {
    assertEquals(requiredScopeFor(method, path), scope, `${method} ${path}`);
  }
});

Deno.test('isSessionOnlyV1Path matches backup downloads without over-matching sibling paths', () => {
  assert(isSessionOnlyV1Path('/api/v1/backups/download'));
  assert(isSessionOnlyV1Path('/api/v1/backups/download/backup-2026-01-01.tar.gz'));
  assertFalse(isSessionOnlyV1Path('/api/v1/backups/downloads/other'));
  assertFalse(isSessionOnlyV1Path('/api/v1/metrics'));
});

migratedTest(
  'session-only backup download enforces session under remote AUTH=local and preserves bypass modes',
  async () => {
    const userId = usersQueries.create('admin', 'hash');
    const sessionToken = sessionsQueries.create(userId, 1);
    const { secret: adminSecret } = createApiToken({ name: 'admin-local', scopes: ['admin'], expiresInDays: null });
    const backupPath = '/api/v1/backups/download/backup-2026-01-01-000000.tar.gz';

    await withAuthMode('local', () => {
      const remoteHeader = getAuthState(fakeEvent(backupPath, { 'X-Api-Key': adminSecret }, undefined, '203.0.113.10'));
      assertEquals(remoteHeader.user, null);
      assertEquals(remoteHeader.principal, null);

      const remoteQuery = getAuthState(fakeEvent(`${backupPath}?apikey=${adminSecret}`, {}, undefined, '203.0.113.10'));
      assertEquals(remoteQuery.user, null);
      assertEquals(remoteQuery.principal, null);

      const remoteSession = getAuthState(
        fakeEvent(backupPath, { 'X-Api-Key': adminSecret }, sessionToken, '203.0.113.10')
      );
      assertEquals(remoteSession.user?.id, userId);
      assertEquals(remoteSession.principal?.kind, 'session');

      const localBypass = getAuthState(fakeEvent(backupPath, {}, undefined, '127.0.0.1'));
      assertEquals(localBypass.skipAuth, true);
      assertEquals(localBypass.principal?.kind, 'bypass');
    });

    await withAuthMode('off', () => {
      const offBypass = getAuthState(fakeEvent(backupPath, {}, undefined, '203.0.113.10'));
      assertEquals(offBypass.skipAuth, true);
      assertEquals(offBypass.principal?.kind, 'bypass');
    });
  }
);

Deno.test('hasScope: admin implies every scope; otherwise exact membership', () => {
  for (const scope of ['read', 'mcp', 'sync:apply', 'admin'] as const) {
    assert(hasScope(['admin'], scope));
  }
  assert(hasScope(['read'], 'read'));
  assertFalse(hasScope(['read'], 'admin'));
  assertFalse(hasScope(['read'], 'mcp'));
  assertFalse(hasScope(['sync:apply'], 'read'));
  assertFalse(hasScope([], 'read'));
});

migratedTest('enforceTokenScope returns 403 for an under-scoped token and passes otherwise', async () => {
  usersQueries.create('admin', 'hash');
  const { secret } = createApiToken({ name: 'reader', scopes: ['read'], expiresInDays: null });

  await withAuthMode('on', async () => {
    const principal = getAuthState(fakeEvent('/api/v1/metrics', { 'X-Api-Key': secret })).principal;
    assertEquals(principal?.kind, 'token');

    const patchEvent = {
      url: new URL('http://praxrr.test/api/v1/canary/settings'),
      request: new Request('http://praxrr.test/api/v1/canary/settings', { method: 'PATCH' }),
    };
    const denied = enforceTokenScope(patchEvent, principal);
    assertEquals(denied?.status, 403);
    assertEquals(denied?.headers.get('Content-Type'), 'application/json');
    assertEquals(await denied?.json(), { error: 'Forbidden', requiredScope: 'admin' });

    assertEquals(enforceTokenScope(fakeEvent('/api/v1/metrics'), principal), null);

    const session: AuthPrincipal = { kind: 'session', scopes: ['admin'] };
    assertEquals(enforceTokenScope(patchEvent, session), null);
    assertEquals(enforceTokenScope(patchEvent, null), null);
  });
});
