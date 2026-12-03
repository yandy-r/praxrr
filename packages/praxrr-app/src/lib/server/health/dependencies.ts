import type { components } from '$api/v1.d.ts';
import { getLastSuccessfulContact } from '$arr/instanceContacts.ts';
import { isParserHealthy } from '$arr/parser/index.ts';
import { arrInstancesQueries } from '$db/queries/arrInstances.ts';
import { isPluginsEnabled, pluginHost } from '$server/plugins/index.ts';

const PARSER_HEALTH_TIMEOUT_MS = 2_000;

export async function checkParser(): Promise<components['schemas']['ParserHealth']> {
  return (await isParserHealthy(PARSER_HEALTH_TIMEOUT_MS))
    ? { status: 'healthy' }
    : { status: 'degraded', message: 'Release parser unavailable' };
}

export function checkArrInstances(): components['schemas']['ArrInstancesHealth'] {
  try {
    const instances = arrInstancesQueries.getAll().map((instance) => ({
      instanceId: instance.id,
      enabled: instance.enabled === 1,
      lastSuccessfulContactAt: getLastSuccessfulContact(instance),
    }));
    const missingContact = instances.some((instance) => instance.enabled && instance.lastSuccessfulContactAt === null);
    return { status: missingContact ? 'degraded' : 'healthy', instances };
  } catch {
    return {
      status: 'degraded',
      instances: [],
      message: 'Could not read Arr contact history',
    };
  }
}

export function checkPlugins(): components['schemas']['PluginsHealth'] {
  const enabled = isPluginsEnabled();
  if (!enabled) return { status: 'healthy', enabled };

  const message = pluginHost.getReloadIssue();
  return message ? { status: 'degraded', enabled, message } : { status: 'healthy', enabled };
}
