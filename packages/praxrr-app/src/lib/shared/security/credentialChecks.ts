import { clamp0100 } from './policy.ts';
import type { SecurityCheck, SecurityCheckId } from './types.ts';
import { rec, result } from './checkResult.ts';

const APP_KEY_AT_REST_WEIGHT = 15;
const CREDENTIAL_ROTATION_WEIGHT = 15;

const ROTATION_PER_STALE_PENALTY = 20;

// --- app_key_at_rest --------------------------------------------------------------------------

const ID_APP_KEY: SecurityCheckId = 'app_key_at_rest';
const LABEL_APP_KEY = 'Praxrr API tokens at rest';

export const appKeyAtRest: SecurityCheck = {
  id: ID_APP_KEY,
  label: LABEL_APP_KEY,
  weight: APP_KEY_AT_REST_WEIGHT,
  score(inputs) {
    const W = APP_KEY_AT_REST_WEIGHT;
    // AUTH=off bypasses token authentication entirely, so stored tokens are not a live auth vector.
    if (inputs.authMode === 'off') {
      return result(
        ID_APP_KEY,
        LABEL_APP_KEY,
        null,
        W,
        'na',
        false,
        null,
        ['API tokens are not an active authentication path in this mode.'],
        []
      );
    }
    if (inputs.apiTokens === null) {
      return result(
        ID_APP_KEY,
        LABEL_APP_KEY,
        null,
        W,
        'na',
        false,
        null,
        ['API token state could not be read; this check was not measured.'],
        []
      );
    }
    const { activeCount, legacyActive } = inputs.apiTokens;
    if (activeCount === 0) {
      return result(ID_APP_KEY, LABEL_APP_KEY, 100, W, 'pass', false, null, ['No API tokens are active.'], []);
    }
    if (!legacyActive) {
      return result(
        ID_APP_KEY,
        LABEL_APP_KEY,
        100,
        W,
        'pass',
        false,
        null,
        [`${activeCount} scoped API token(s) are active; tokens are stored as SHA-256 hashes.`],
        []
      );
    }
    return result(
      ID_APP_KEY,
      LABEL_APP_KEY,
      70,
      W,
      'attention',
      false,
      null,
      ['The deprecated legacy API key is still active as an admin token.'],
      [
        rec(
          'The legacy API key is still active',
          [
            'It was migrated to an admin token with full API access. Create scoped tokens for each integration, then revoke the legacy key.',
          ],
          'warning',
          {
            kind: 'settings-link',
            href: '/settings/security',
            label: 'Revoke the legacy API key after moving integrations to scoped tokens in Settings → Security',
          }
        ),
      ]
    );
  },
};

// --- credential_rotation ----------------------------------------------------------------------

const ID_ROTATION: SecurityCheckId = 'credential_rotation';
const LABEL_ROTATION = 'Arr credential key freshness';

export const credentialRotation: SecurityCheck = {
  id: ID_ROTATION,
  label: LABEL_ROTATION,
  weight: CREDENTIAL_ROTATION_WEIGHT,
  score(inputs) {
    const W = CREDENTIAL_ROTATION_WEIGHT;
    const { activeVersion, configuredVersions, instanceKeyVersions } = inputs.rotation;

    if (configuredVersions.length <= 1) {
      return result(
        ID_ROTATION,
        LABEL_ROTATION,
        null,
        W,
        'na',
        false,
        null,
        ['A single credential key version is configured — no rotation is in progress.'],
        []
      );
    }
    if (instanceKeyVersions.length === 0) {
      return result(ID_ROTATION, LABEL_ROTATION, null, W, 'na', false, null, ['No enabled instances to evaluate.'], []);
    }

    // Only rows we can actually DECRYPT (their key version is still configured) AND that sit under a
    // retired-but-present version count as stale. A row under a key that was dropped from
    // ARR_CREDENTIAL_PREVIOUS_KEYS is undecryptable — a broken/functional state (drift's concern),
    // not a re-saveable rotation lag, so it must not be scored here with "re-save" advice.
    const stale = instanceKeyVersions.filter(
      (i) => i.keyVersion !== null && i.keyVersion !== activeVersion && configuredVersions.includes(i.keyVersion)
    );
    if (stale.length === 0) {
      return result(
        ID_ROTATION,
        LABEL_ROTATION,
        100,
        W,
        'pass',
        false,
        null,
        [`All ${instanceKeyVersions.length} instance(s) are encrypted under the current key.`],
        []
      );
    }

    const score = clamp0100(100 - ROTATION_PER_STALE_PENALTY * stale.length);
    const firstStale = stale[0].instanceId;
    return result(
      ID_ROTATION,
      LABEL_ROTATION,
      score,
      W,
      'attention',
      false,
      null,
      [`${stale.length} instance(s) are still encrypted under a retired key version.`],
      [
        rec(
          `${stale.length} instance(s) use a retired credential key`,
          [
            'Re-save each affected Arr connection to re-encrypt its API key under the current master key, then you can drop the old key from ARR_CREDENTIAL_PREVIOUS_KEYS.',
          ],
          'warning',
          { kind: 'instance-link', instanceId: firstStale, href: `/arr/${firstStale}`, label: 'Re-save to re-encrypt' }
        ),
      ]
    );
  },
};
