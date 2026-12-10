import { config } from '#config';
import { createArrClient } from '#arr/factory.ts';
import { logger } from '#logger/logger.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { encryptArrInstanceApiKey } from '#server/utils/encryption/arr-credentials.ts';
import {
  inspectArrInstanceEnvKeys,
  parseArrInstanceEnvVars,
  type ParsedEnvInstanceDescriptor,
} from '#arr/envInstanceParsing.ts';
import { selectEnvDescriptor } from '#arr/envInstanceDeclarations.ts';

export {
  parseArrInstanceEnvVars,
  parseEnabledFromEnv,
  parseExternalUrlFromEnv,
  parseTagsFromEnv,
  type ParsedEnvInstanceDescriptor,
} from '#arr/envInstanceParsing.ts';
export { buildEnvInstanceDeclarationMatcher, isEnvInstanceDeclared } from '#arr/envInstanceDeclarations.ts';

export interface ReconcileEnvInstancesResult {
  created: number;
  updated: number;
  disabled: number;
  skippedConflictUi: number;
  skippedDuplicateEnvKey: number;
  validationSuccesses: number;
  validationFailures: number;
  errors: number;
}

const ARR_TEST_TIMEOUT_MS = 3000;
const ARR_TEST_RETRIES = 0;

async function validateInstanceConnection(
  descriptor: ParsedEnvInstanceDescriptor
): Promise<{ connected: boolean; version: string | null }> {
  const client = createArrClient(descriptor.type, descriptor.url, descriptor.apiKey, {
    timeout: ARR_TEST_TIMEOUT_MS,
    retries: ARR_TEST_RETRIES,
  });

  try {
    const status = await client.getSystemStatus();
    return { connected: status.ok, version: status.ok ? status.version : null };
  } finally {
    client.close();
  }
}

export async function reconcileEnvInstances(): Promise<ReconcileEnvInstancesResult> {
  const envKeys = inspectArrInstanceEnvKeys();
  await logger.debug('Discovered environment instance variables', {
    source: 'Setup',
    meta: {
      allEnvInstanceKeys: envKeys.all,
      unsupportedArrAppTypeKeys: envKeys.unsupported,
      count: envKeys.all.length,
    },
  });

  if (envKeys.unsupported.length > 0) {
    await logger.warn('Unsupported Arr app type detected in environment instance variables', {
      source: 'Setup',
      meta: { unsupportedArrAppTypeKeys: envKeys.unsupported },
    });
  }

  const metrics: ReconcileEnvInstancesResult = {
    created: 0,
    updated: 0,
    disabled: 0,
    skippedConflictUi: 0,
    skippedDuplicateEnvKey: 0,
    validationSuccesses: 0,
    validationFailures: 0,
    errors: 0,
  };

  const parsed = parseArrInstanceEnvVars();
  if (envKeys.all.length > 0 && parsed.length === 0) {
    await logger.warn('No environment instances parsed from env variables; check required URL+API_KEY pairs', {
      source: 'Setup',
      meta: { envInstanceKeys: envKeys.all },
    });
  }

  await logger.debug('Parsed environment instances for reconciliation', {
    source: 'Setup',
    meta: {
      count: parsed.length,
      instances: parsed.map((instance) => ({
        type: instance.type,
        index: instance.index,
        name: instance.name,
        url: instance.url,
        enabled: instance.enabled,
        tagCount: instance.tags.length,
      })),
    },
  });

  const seenApiKeyFingerprints = new Set<string>();
  const activeApiKeyFingerprints = new Set<string>();

  for (const descriptor of parsed) {
    const selection = await selectEnvDescriptor(descriptor, seenApiKeyFingerprints);
    if (selection.status !== 'selected') {
      if (selection.status === 'duplicate') {
        metrics.skippedDuplicateEnvKey += 1;
      } else if (selection.status === 'uiConflict') {
        metrics.skippedConflictUi += 1;
      } else {
        metrics.errors += 1;
      }
      continue;
    }
    const { apiKeyFingerprint, existing } = selection;

    const encryptedApiKey = await encryptArrInstanceApiKey(descriptor.apiKey);
    const encryptedApiKeyPayload = {
      ciphertext: encryptedApiKey.credential.ciphertext,
      nonce: encryptedApiKey.credential.nonce,
      keyVersion: encryptedApiKey.credential.keyVersion,
      fingerprint: encryptedApiKey.fingerprint.value,
    };

    const existingByName = !existing ? arrInstancesQueries.getBySourceAndName('env', descriptor.name) : undefined;

    activeApiKeyFingerprints.add(apiKeyFingerprint);

    let detectedVersion: string | null = null;
    try {
      if (config.validateInstances) {
        try {
          const { connected, version } = await validateInstanceConnection(descriptor);
          if (!connected) {
            metrics.validationFailures += 1;
            throw new Error(`Validation failed for ${descriptor.type} instance ${descriptor.name}`);
          }
          detectedVersion = version;
        } catch (error) {
          if (!(error instanceof Error && error.message.startsWith('Validation failed for '))) {
            metrics.validationFailures += 1;
          }
          throw error;
        }

        metrics.validationSuccesses += 1;
      }

      if (existing && existing.source === 'env') {
        const updated = arrInstancesQueries.updateEnvInstanceByApiKey(
          apiKeyFingerprint,
          {
            type: descriptor.type,
            url: descriptor.url,
            externalUrl: descriptor.externalUrl,
            apiKey: '',
            name: descriptor.name,
            tags: descriptor.tags,
            enabled: descriptor.enabled,
            source: 'env',
          },
          encryptedApiKeyPayload
        );
        if (!updated) {
          throw new Error('No env instance found for requested API key');
        }

        metrics.updated += 1;
        continue;
      }

      if (existingByName && existingByName.source === 'env') {
        const updated = arrInstancesQueries.updateEnvInstanceById(
          existingByName.id,
          {
            type: descriptor.type,
            url: descriptor.url,
            externalUrl: descriptor.externalUrl,
            apiKey: '',
            name: descriptor.name,
            tags: descriptor.tags,
            enabled: descriptor.enabled,
            source: 'env',
          },
          encryptedApiKeyPayload
        );
        if (!updated) {
          throw new Error('No env instance found for name-based key rotation');
        }

        metrics.updated += 1;
        continue;
      }

      const id = arrInstancesQueries.create(
        {
          name: descriptor.name,
          type: descriptor.type,
          url: descriptor.url,
          externalUrl: descriptor.externalUrl,
          apiKey: '',
          apiKeyFingerprint: apiKeyFingerprint,
          tags: descriptor.tags,
          enabled: descriptor.enabled,
          source: 'env',
        },
        encryptedApiKeyPayload
      );
      if (id === 0) {
        throw new Error('Failed to create env instance');
      }

      // Persist the version observed during validation (reuses that probe — no
      // extra I/O). Best-effort: a failure here never fails reconciliation.
      if (detectedVersion) {
        try {
          arrInstancesQueries.setDetectedVersion(id, {
            version: detectedVersion,
            detectedAt: new Date().toISOString(),
          });
        } catch {
          // Non-fatal: version refreshes on the first sync.
        }
      }

      metrics.created += 1;
    } catch {
      metrics.errors += 1;
    }
  }

  try {
    metrics.disabled = arrInstancesQueries.disableEnvInstancesMissingApiKeys([...activeApiKeyFingerprints]);
  } catch {
    metrics.errors += 1;
  }

  return metrics;
}
