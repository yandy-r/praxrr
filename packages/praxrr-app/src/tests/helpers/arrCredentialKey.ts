import { config } from '#config';

/** Throwaway test-only master key (32 bytes of 0x01). Never a real key. */
export const TEST_ARR_MASTER_KEY = 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=';
export const TEST_ARR_MASTER_KEY_VERSION = 'v-test';

type MutableConfig = {
  arrCredentialMasterKey: string | null;
  arrCredentialMasterKeyVersion: string | null;
  arrCredentialPreviousKeys: string | null;
};

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) Deno.env.delete(name);
  else Deno.env.set(name, value);
}

/**
 * Point Arr credential encryption at the throwaway test key (env and the loaded config) so tests
 * pass in a clean environment. Returns a function that restores the previous values.
 */
export function useTestArrCredentialKey(
  key: string = TEST_ARR_MASTER_KEY,
  keyVersion: string = TEST_ARR_MASTER_KEY_VERSION
): () => void {
  const mutableConfig = config as unknown as MutableConfig;
  const originalConfig = {
    masterKey: mutableConfig.arrCredentialMasterKey,
    keyVersion: mutableConfig.arrCredentialMasterKeyVersion,
    previousKeys: mutableConfig.arrCredentialPreviousKeys,
  };
  const originalEnvKey = Deno.env.get('ARR_CREDENTIAL_MASTER_KEY');
  const originalEnvVersion = Deno.env.get('ARR_CREDENTIAL_MASTER_KEY_VERSION');

  Deno.env.set('ARR_CREDENTIAL_MASTER_KEY', key);
  Deno.env.set('ARR_CREDENTIAL_MASTER_KEY_VERSION', keyVersion);
  mutableConfig.arrCredentialMasterKey = key;
  mutableConfig.arrCredentialMasterKeyVersion = keyVersion;
  mutableConfig.arrCredentialPreviousKeys = null;

  return () => {
    mutableConfig.arrCredentialMasterKey = originalConfig.masterKey;
    mutableConfig.arrCredentialMasterKeyVersion = originalConfig.keyVersion;
    mutableConfig.arrCredentialPreviousKeys = originalConfig.previousKeys;
    restoreEnv('ARR_CREDENTIAL_MASTER_KEY', originalEnvKey);
    restoreEnv('ARR_CREDENTIAL_MASTER_KEY_VERSION', originalEnvVersion);
  };
}

/** Run `fn` with the throwaway test key active, restoring the previous key afterwards. */
export async function withTestArrCredentialKey<T>(
  fn: () => T | Promise<T>,
  key: string = TEST_ARR_MASTER_KEY,
  keyVersion: string = TEST_ARR_MASTER_KEY_VERSION
): Promise<T> {
  const restore = useTestArrCredentialKey(key, keyVersion);
  try {
    return await fn();
  } finally {
    restore();
  }
}
