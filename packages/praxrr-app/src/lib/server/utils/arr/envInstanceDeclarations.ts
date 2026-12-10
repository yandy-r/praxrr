import { arrInstancesQueries, type ArrInstance } from '#db/queries/arrInstances.ts';
import { deriveArrInstanceApiKeyFingerprint } from '#server/utils/encryption/arr-credentials.ts';
import { parseArrInstanceEnvVars, type ParsedEnvInstanceDescriptor } from '#arr/envInstanceParsing.ts';

type EnvDescriptorSelection =
  | { status: 'selected'; apiKeyFingerprint: string; existing: ArrInstance | undefined }
  | { status: 'duplicate' | 'uiConflict' | 'fingerprintError' };

export async function selectEnvDescriptor(
  descriptor: ParsedEnvInstanceDescriptor,
  seenApiKeyFingerprints: Set<string>
): Promise<EnvDescriptorSelection> {
  let apiKeyFingerprint: string;
  try {
    apiKeyFingerprint = (await deriveArrInstanceApiKeyFingerprint(descriptor.apiKey)).value;
  } catch {
    return { status: 'fingerprintError' };
  }

  if (seenApiKeyFingerprints.has(apiKeyFingerprint)) {
    return { status: 'duplicate' };
  }
  // The first descriptor reserves the fingerprint even if it conflicts with a UI instance.
  seenApiKeyFingerprints.add(apiKeyFingerprint);

  if (arrInstancesQueries.getBySourceAndName('ui', descriptor.name) !== undefined) {
    return { status: 'uiConflict' };
  }

  const existing = arrInstancesQueries.getByApiKey(apiKeyFingerprint);
  if (existing && existing.source !== 'env') {
    return { status: 'uiConflict' };
  }

  return { status: 'selected', apiKeyFingerprint, existing };
}

/**
 * Whether an env-sourced instance still matches a declaration selected by reconciliation.
 * Selected descriptors can match by fingerprint or name. If declarations cannot be evaluated,
 * report the instance as declared to avoid deleting a row that may still be managed by env.
 */
export async function isEnvInstanceDeclared(instance: {
  name: string;
  api_key_fingerprint: string | null;
}): Promise<boolean> {
  try {
    const seenApiKeyFingerprints = new Set<string>();
    for (const descriptor of parseArrInstanceEnvVars()) {
      const selection = await selectEnvDescriptor(descriptor, seenApiKeyFingerprints);
      if (selection.status === 'fingerprintError') {
        return true;
      }
      if (
        selection.status === 'selected' &&
        (selection.apiKeyFingerprint === instance.api_key_fingerprint || descriptor.name === instance.name)
      ) {
        return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

/** Evaluate declarations once for a list load, without retaining them across requests. */
export async function buildEnvInstanceDeclarationMatcher(): Promise<
  (instance: Pick<ArrInstance, 'name' | 'api_key_fingerprint'>) => boolean
> {
  try {
    const names = new Set<string>();
    const fingerprints = new Set<string>();
    const seenApiKeyFingerprints = new Set<string>();
    for (const descriptor of parseArrInstanceEnvVars()) {
      const selection = await selectEnvDescriptor(descriptor, seenApiKeyFingerprints);
      if (selection.status === 'fingerprintError') {
        return () => true;
      }
      if (selection.status === 'selected') {
        names.add(descriptor.name);
        fingerprints.add(selection.apiKeyFingerprint);
      }
    }
    return ({ name, api_key_fingerprint }) =>
      names.has(name) || (api_key_fingerprint !== null && fingerprints.has(api_key_fingerprint));
  } catch {
    // An incomplete evaluation must not present env instances as deletable.
    return () => true;
  }
}
